"""Application logic: building quizzes, scoring them and reading results.
app.py handles HTTP; this file does the work behind each endpoint."""
import json
import random
from datetime import datetime, timezone

from werkzeug.security import generate_password_hash

import model
import recommendations as rec

TOPICS_PER_QUIZ = 5


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def create_student(db, name, email, department, password):
    cursor = db.execute(
        "INSERT INTO students (name, email, department, password_hash, created_at) "
        "VALUES (?, ?, ?, ?, ?)",
        (name, email, department, generate_password_hash(password), now()))
    return db.execute("SELECT * FROM students WHERE id = ?", (cursor.lastrowid,)).fetchone()


# ---------------------------------------------------------------- reading results
def latest_topics(db, student_id, domain_id=None):
    """The newest result and ML prediction for every topic the student has attempted."""
    sql = """
        SELECT t.domain, t.topic, t.correct, t.total, t.accuracy, t.previous_accuracy,
               t.improvement, t.assessment_id, a.score AS assessment_score,
               p.predicted_level AS level, p.confidence, p.difficulty,
               p.prob_weak, p.prob_average, p.prob_strong
        FROM topic_performance t
        JOIN ml_predictions p ON p.topic_performance_id = t.id
        JOIN assessments a ON a.id = t.assessment_id
        WHERE t.id IN (SELECT MAX(id) FROM topic_performance
                       WHERE student_id = ? GROUP BY domain, topic)
    """
    values = [student_id]
    if domain_id:
        sql += " AND t.domain = ?"
        values.append(domain_id)
    return [dict(r) for r in db.execute(sql + " ORDER BY p.difficulty DESC, t.topic", values)]


def assessment_summaries(db, student_id):
    """Every assessment, oldest first, with per-topic results."""
    rows = [dict(r) for r in db.execute(
        "SELECT * FROM assessments WHERE student_id = ? ORDER BY id", (student_id,))]
    topics = {}
    for t in db.execute(
            "SELECT t.assessment_id, t.topic, t.correct, t.total, t.accuracy, "
            "t.previous_accuracy, t.improvement, p.predicted_level AS level, p.confidence, "
            "p.difficulty FROM topic_performance t "
            "JOIN ml_predictions p ON p.topic_performance_id = t.id "
            "WHERE t.student_id = ? ORDER BY t.id", (student_id,)):
        item = dict(t)
        topics.setdefault(item.pop("assessment_id"), []).append(item)
    last_score = {}
    for row in rows:
        row.pop("student_id")
        row["topics"] = topics.get(row["id"], [])
        row["change"] = (None if row["domain"] not in last_score
                         else row["score"] - last_score[row["domain"]])
        last_score[row["domain"]] = row["score"]
    return rows


def assessment_detail(db, student_id, assessment_id):
    summary = next((a for a in assessment_summaries(db, student_id)
                    if a["id"] == assessment_id), None)
    if summary is None:
        return None
    summary["review"] = []
    for answer in db.execute(
            "SELECT * FROM assessment_answers WHERE assessment_id = ? ORDER BY id",
            (assessment_id,)):
        question = rec.QUESTIONS[answer["question_id"]]
        summary["review"].append({
            "topic": answer["topic"], "question": question["question"],
            "code": question["code"], "options": json.loads(answer["options"]),
            "answer": answer["correct_index"], "selected": answer["selected_index"],
            "explanation": question["explanation"],
        })
    return summary


def save_study_plan(db, student_id, domain_id, assessment_id):
    plan = rec.build_plan(domain_id, latest_topics(db, student_id, domain_id))
    db.execute("DELETE FROM study_recommendations WHERE student_id = ? AND domain = ?",
               (student_id, domain_id))
    db.executemany(
        "INSERT INTO study_recommendations (student_id, assessment_id, domain, topic, level, "
        "priority, hours, reason, tip, tasks, resources, created_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [(student_id, assessment_id, domain_id, p["topic"], p["level"], p["priority"],
          p["hours"], p["reason"], p["tip"], json.dumps(p["tasks"]),
          json.dumps(p["resources"]), now()) for p in plan])


def read_study_plans(db, student_id):
    done = {(r["domain"], r["topic"], r["task_index"]) for r in db.execute(
        "SELECT * FROM completed_tasks WHERE student_id = ?", (student_id,))}
    plans = {domain_id: [] for domain_id in rec.DOMAINS}
    for row in db.execute(
            "SELECT * FROM study_recommendations WHERE student_id = ? ORDER BY priority",
            (student_id,)):
        item = dict(row)
        item["tasks"] = [{"text": t, "done": (row["domain"], row["topic"], i) in done}
                         for i, t in enumerate(json.loads(row["tasks"]))]
        item["resources"] = json.loads(row["resources"])
        plans[row["domain"]].append(item)
    return plans


def build_quiz(domain, mastery, focus):
    """Pick 5 topics with 2 questions each (10 questions). A retest starts with the
    topics predicted Weak (otherwise Average), then unseen and low-scoring topics."""
    names = [t["name"] for t in domain["topics"]]
    random.shuffle(names)
    chosen = []
    if focus:
        weak = [n for n in names if n in mastery and mastery[n]["level"] == "Weak"]
        average = [n for n in names if n in mastery and mastery[n]["level"] == "Average"]
        chosen = (weak or average)[:TOPICS_PER_QUIZ]
    is_retest = bool(chosen)
    rest = [n for n in names if n not in chosen]
    rest.sort(key=lambda n: mastery[n]["accuracy"] if n in mastery else -1)
    chosen = (chosen + rest)[:TOPICS_PER_QUIZ]
    items = []
    for question in domain["questions"]:
        if question["topic"] in chosen:
            order = random.sample(range(4), 4)  # shuffle the options
            items.append({"id": question["id"], "order": order,
                          "answer": order.index(question["answer"])})
    random.shuffle(items)
    return items, is_retest


def record_assessment(db, student_id, domain_id, items, selected, is_retest, taken_at=None):
    """Score a quiz, run the ML model on each topic and save everything."""
    taken_at = taken_at or now()
    previous = {t["topic"]: t["accuracy"]
                for t in latest_topics(db, student_id, domain_id)}
    tallies, correct = {}, 0
    for item, choice in zip(items, selected):
        tally = tallies.setdefault(rec.QUESTIONS[item["id"]]["topic"], [0, 0])
        tally[1] += 1
        if choice == item["answer"]:
            tally[0] += 1
            correct += 1
    score = round(100 * correct / len(items))
    assessment_id = db.execute(
        "INSERT INTO assessments (student_id, domain, taken_at, correct, total, score, "
        "is_retest) VALUES (?, ?, ?, ?, ?, ?, ?)",
        (student_id, domain_id, taken_at, correct, len(items), score, int(is_retest))).lastrowid
    for item, choice in zip(items, selected):
        q = rec.QUESTIONS[item["id"]]
        db.execute(
            "INSERT INTO assessment_answers (assessment_id, question_id, topic, options, "
            "correct_index, selected_index, is_correct) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (assessment_id, q["id"], q["topic"],
             json.dumps([q["options"][i] for i in item["order"]]),
             item["answer"], choice, int(choice == item["answer"])))

    topics = list(tallies)
    features = [model.build_features(score, *tallies[t], previous.get(t)) for t in topics]
    for topic, row, result in zip(topics, features, model.predict(features)):
        c, n = tallies[topic]
        before = previous.get(topic)
        performance_id = db.execute(
            "INSERT INTO topic_performance (assessment_id, student_id, domain, topic, correct, "
            "total, accuracy, previous_accuracy, improvement) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (assessment_id, student_id, domain_id, topic, c, n, row["topic_accuracy"],
             before, None if before is None else row["improvement"])).lastrowid
        p = result["probabilities"]
        db.execute(
            "INSERT INTO ml_predictions (topic_performance_id, predicted_level, confidence, "
            "prob_weak, prob_average, prob_strong, difficulty, features, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (performance_id, result["level"], result["confidence"], p.get("Weak", 0),
             p.get("Average", 0), p.get("Strong", 0), result["difficulty"],
             json.dumps(row), taken_at))
    save_study_plan(db, student_id, domain_id, assessment_id)
    return assessment_id
