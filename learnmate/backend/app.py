"""LearnMate Flask backend: REST API (JSON) and static front end.

Run:  python backend/app.py    then open http://127.0.0.1:5000
"""
import hashlib
import json
import os
import re
import secrets
import sqlite3
from functools import wraps
from pathlib import Path

from flask import Flask, g, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash

import database
import model
import recommendations as rec
import seed_data
from services import (assessment_detail, assessment_summaries, build_quiz, create_student,
                      latest_topics, now, read_study_plans, record_assessment, save_study_plan)

FRONTEND = Path(__file__).resolve().parent.parent / "frontend"
DEPARTMENTS = ["B.Tech CSE", "B.Tech IT", "B.Tech AI and Data Science", "B.E. CSE",
               "BCA", "MCA", "M.Tech CSE", "Other engineering stream"]
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")

app = Flask(__name__, static_folder=str(FRONTEND), static_url_path="")
app.config["MAX_CONTENT_LENGTH"] = 64 * 1024


class ApiError(Exception):
    def __init__(self, message, status=400, fields=None):
        super().__init__(message)
        self.message, self.status, self.fields = message, status, fields


@app.errorhandler(ApiError)
def handle_api_error(error):
    return jsonify(error=error.message, fields=error.fields or {}), error.status


@app.errorhandler(HTTPException)
def handle_http_error(error):
    return jsonify(error=error.description), error.code


@app.errorhandler(Exception)
def handle_unexpected_error(error):
    app.logger.exception(error)
    return jsonify(error="Something went wrong on the server."), 500


def body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError("Send a JSON object in the request body.")
    return data


def text(data, key):
    value = data.get(key)
    return value.strip() if isinstance(value, str) else ""


def get_domain(domain_id):
    if not isinstance(domain_id, str) or domain_id not in rec.DOMAINS:
        raise ApiError("Unknown programming domain.", 404)
    return rec.DOMAINS[domain_id]


# ---------------------------------------------------------------- authentication
def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def public_student(row):
    return {k: row[k] for k in ("id", "name", "email", "department", "created_at")}


def start_session(db, student):
    token = secrets.token_urlsafe(32)
    db.execute("INSERT INTO sessions VALUES (?, ?, ?)",
               (token_hash(token), student["id"], now()))
    return jsonify(token=token, student=public_student(student))


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        token = request.headers.get("Authorization", "").removeprefix("Bearer ").strip()
        with database.connect() as db:
            row = db.execute(
                "SELECT s.* FROM sessions x JOIN students s ON s.id = x.student_id "
                "WHERE x.token_hash = ?", (token_hash(token),)).fetchone()
        if row is None:
            raise ApiError("Please log in again.", 401)
        g.student, g.token = row, token
        return view(*args, **kwargs)
    return wrapper


@app.post("/api/auth/register")
def register():
    data = body()
    name, email = text(data, "name"), text(data, "email").lower()
    department = text(data, "department")
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    errors = {}
    if not 2 <= len(name) <= 80:
        errors["name"] = "Enter your full name."
    if not EMAIL_RE.match(email) or len(email) > 120:
        errors["email"] = "Enter a valid email address, like name@college.edu."
    if (len(password) < 8 or len(password) > 128 or not re.search("[a-z]", password)
            or not re.search("[A-Z]", password) or not re.search(r"\d", password)):
        errors["password"] = ("Use at least 8 characters with an uppercase letter, "
                              "a lowercase letter and a number.")
    if department not in DEPARTMENTS:
        errors["department"] = "Choose your course or department."
    if errors:
        raise ApiError("Check the highlighted fields.", 400, errors)
    try:
        with database.connect() as db:
            student = create_student(db, name, email, department, password)
            return start_session(db, student), 201
    except sqlite3.IntegrityError:
        message = "An account with this email already exists. Log in instead."
        raise ApiError(message, 409, {"email": message})


@app.post("/api/auth/login")
def login():
    data = body()
    email = text(data, "email").lower()
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    with database.connect() as db:
        student = db.execute("SELECT * FROM students WHERE email = ?", (email,)).fetchone()
        if student is None or not check_password_hash(student["password_hash"], password):
            raise ApiError("Email or password is incorrect. Check both and try again.", 401)
        return start_session(db, student)


@app.post("/api/auth/logout")
@login_required
def logout():
    with database.connect() as db:
        db.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash(g.token),))
    return jsonify(ok=True)


@app.get("/api/auth/me")
@login_required
def me():
    return jsonify(student=public_student(g.student))


# ---------------------------------------------------------------- domains
@app.get("/api/domains")
def domains():
    return jsonify(departments=DEPARTMENTS, domains=[{
        "id": d["id"], "name": d["name"], "desc": d["desc"],
        "topics": [t["name"] for t in d["topics"]],
        "question_count": len(d["questions"]),
    } for d in rec.DOMAINS.values()])


# ---------------------------------------------------------------- assessments
@app.post("/api/assessments/start")
@login_required
def start_assessment():
    data = body()
    domain = get_domain(data.get("domain"))
    with database.connect() as db:
        mastery = {t["topic"]: t for t in latest_topics(db, g.student["id"], domain["id"])}
        items, is_retest = build_quiz(domain, mastery, data.get("retest") is True)
        quiz_id = secrets.token_urlsafe(16)
        db.execute("DELETE FROM quizzes WHERE student_id = ?", (g.student["id"],))
        db.execute("INSERT INTO quizzes VALUES (?, ?, ?, ?, ?, 0, ?)",
                   (quiz_id, g.student["id"], domain["id"], json.dumps(items),
                    int(is_retest), now()))
    questions = []
    for item in items:  # answers and explanations are NOT sent to the browser
        q = rec.QUESTIONS[item["id"]]
        questions.append({"type": q["type"], "question": q["question"], "code": q["code"],
                          "options": [q["options"][i] for i in item["order"]]})
    return jsonify(quiz_id=quiz_id, domain=domain["id"], retest=is_retest,
                   questions=questions), 201


@app.post("/api/assessments/submit")
@login_required
def submit_assessment():
    data = body()
    quiz_id, selected = data.get("quiz_id"), data.get("answers")
    if not isinstance(quiz_id, str) or not isinstance(selected, list):
        raise ApiError("quiz_id and a list of answers are required.")
    with database.connect() as db:
        quiz = db.execute("SELECT * FROM quizzes WHERE id = ? AND student_id = ?",
                          (quiz_id, g.student["id"])).fetchone()
        if quiz is None:
            raise ApiError("This assessment has expired. Start a new one.", 404)
        items = json.loads(quiz["items"])
        valid = lambda a: a is None or (type(a) is int and 0 <= a <= 3)
        if len(selected) != len(items) or not all(map(valid, selected)):
            raise ApiError(f"Send {len(items)} answers, each 0 to 3 or null.")
        # This update succeeds once only, so a double click cannot save two results.
        if db.execute("UPDATE quizzes SET submitted = 1 WHERE id = ? AND submitted = 0",
                      (quiz_id,)).rowcount != 1:
            raise ApiError("This assessment was already submitted.", 409)
        assessment_id = record_assessment(db, g.student["id"], quiz["domain"], items,
                                          selected, quiz["is_retest"])
        return jsonify(assessment_detail(db, g.student["id"], assessment_id)), 201


@app.get("/api/assessments")
@login_required
def assessment_history():
    with database.connect() as db:
        return jsonify(assessments=assessment_summaries(db, g.student["id"]))


@app.get("/api/assessments/<int:assessment_id>")
@login_required
def one_assessment(assessment_id):
    with database.connect() as db:
        detail = assessment_detail(db, g.student["id"], assessment_id)
    if detail is None:
        raise ApiError("Assessment not found.", 404)
    return jsonify(detail)


# ---------------------------------------------------------------- ML
def number(data, key, low, high):
    value = data.get(key)
    if type(value) not in (int, float) or not low <= value <= high:
        raise ApiError(f"{key} must be a number from {low} to {high}.")
    return value


@app.post("/api/predict")
@login_required
def predict():
    """Run the trained model on values you supply (handy for demonstrations)."""
    data = body()
    score = number(data, "assessment_score", 0, 100)
    total = number(data, "total_questions", 1, 10)
    correct = number(data, "correct_answers", 0, total)
    previous = (None if data.get("previous_accuracy") is None
                else number(data, "previous_accuracy", 0, 100))
    features = model.build_features(score, correct, total, previous)
    return jsonify(features=features, prediction=model.predict([features])[0])


@app.get("/api/predictions")
@login_required
def predictions():
    with database.connect() as db:
        return jsonify(predictions=latest_topics(db, g.student["id"]))


@app.get("/api/model/evaluation")
@login_required
def model_evaluation():
    return jsonify(model.evaluation())


# ---------------------------------------------------------------- study plan and progress
@app.get("/api/study-plan")
@login_required
def study_plans():
    with database.connect() as db:
        return jsonify(plans=read_study_plans(db, g.student["id"]))


@app.post("/api/study-plan/<domain_id>")
@login_required
def generate_study_plan(domain_id):
    get_domain(domain_id)
    with database.connect() as db:
        last = db.execute("SELECT MAX(id) AS id FROM assessments WHERE student_id = ? "
                          "AND domain = ?", (g.student["id"], domain_id)).fetchone()
        if last["id"] is None:
            raise ApiError("Take an assessment in this domain first.", 404)
        save_study_plan(db, g.student["id"], domain_id, last["id"])
        return jsonify(plan=read_study_plans(db, g.student["id"])[domain_id])


@app.put("/api/study-plan/tasks")
@login_required
def update_task():
    data = body()
    domain = get_domain(data.get("domain"))
    topic, index, done = data.get("topic"), data.get("task_index"), data.get("done")
    if (topic not in [t["name"] for t in domain["topics"]]
            or type(index) is not int or index not in (0, 1) or type(done) is not bool):
        raise ApiError("Invalid practice task.")
    key = (g.student["id"], domain["id"], topic, index)
    with database.connect() as db:
        if done:
            db.execute("INSERT OR IGNORE INTO completed_tasks VALUES (?, ?, ?, ?)", key)
        else:
            db.execute("DELETE FROM completed_tasks WHERE student_id = ? AND domain = ? "
                       "AND topic = ? AND task_index = ?", key)
    return jsonify(ok=True)


@app.get("/api/progress")
@login_required
def progress():
    """Everything the dashboard, study plan and progress pages need."""
    with database.connect() as db:
        student_id = g.student["id"]
        return jsonify(student=public_student(g.student),
                       assessments=assessment_summaries(db, student_id),
                       topics=latest_topics(db, student_id),
                       plans=read_study_plans(db, student_id))


@app.get("/")
def index():
    return send_from_directory(FRONTEND, "index.html")


@app.post("/api/auth/demo")
def demo_login():
    with database.connect() as db:
        return start_session(db, seed_data.ensure_sample_data(db))


database.init_db()
model.load_bundle()

if __name__ == "__main__":
    with database.connect() as connection:
        seed_data.ensure_sample_data(connection)
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", 5000)))
