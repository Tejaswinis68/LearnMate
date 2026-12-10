"""API tests. Run from the project folder:  python -m unittest discover tests"""
import os
import sys
import tempfile
import unittest
from pathlib import Path

os.environ["LEARNMATE_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

import app as learnmate  # noqa: E402
import database  # noqa: E402
import recommendations as rec  # noqa: E402

USER = {"name": "Test Student", "email": "test@college.edu",
        "password": "Passw0rdX", "department": "BCA"}


class LearnMateTests(unittest.TestCase):
    def setUp(self):
        self.client = learnmate.app.test_client()
        with database.connect() as db:
            db.execute("DELETE FROM students")

    def login(self, email=USER["email"]):
        res = self.client.post("/api/auth/register", json={**USER, "email": email})
        self.assertEqual(res.status_code, 201)
        return {"Authorization": "Bearer " + res.get_json()["token"]}

    def take(self, headers, all_correct, retest=False):
        quiz = self.client.post("/api/assessments/start", headers=headers,
                                json={"domain": "c", "retest": retest}).get_json()
        self.assertEqual(len(quiz["questions"]), 10)
        self.assertNotIn("answer", quiz["questions"][0])
        answers = []
        for shown in quiz["questions"]:
            q = next(q for q in rec.DOMAINS["c"]["questions"]
                     if q["question"] == shown["question"] and q["code"] == shown["code"])
            right = shown["options"].index(q["options"][q["answer"]])
            answers.append(right if all_correct else (right + 1) % 4)
        res = self.client.post("/api/assessments/submit", headers=headers,
                               json={"quiz_id": quiz["quiz_id"], "answers": answers})
        self.assertEqual(res.status_code, 201)
        return quiz, answers, res.get_json()

    def test_registration_login_and_errors(self):
        self.login()
        self.assertEqual(self.client.post("/api/auth/register", json=USER).status_code, 409)
        bad = self.client.post("/api/auth/register", json={"email": "x"})
        self.assertEqual(set(bad.get_json()["fields"]), {"name", "email", "password", "department"})
        good = {"email": USER["email"], "password": USER["password"]}
        self.assertEqual(self.client.post("/api/auth/login", json=good).status_code, 200)
        self.assertEqual(self.client.post(
            "/api/auth/login", json={**good, "password": "no"}).status_code, 401)
        self.assertEqual(self.client.post("/api/auth/login", data="{oops").status_code, 400)
        self.assertEqual(self.client.get("/api/progress").status_code, 401)

    def test_assessment_prediction_plan_and_progress(self):
        headers = self.login()
        quiz, answers, first = self.take(headers, all_correct=False)
        self.assertEqual(first["score"], 0)
        self.assertTrue(all(t["level"] == "Weak" for t in first["topics"]))
        again = self.client.post("/api/assessments/submit", headers=headers,
                                 json={"quiz_id": quiz["quiz_id"], "answers": answers})
        self.assertEqual(again.status_code, 409)

        data = self.client.get("/api/progress", headers=headers).get_json()
        self.assertEqual(len(data["plans"]["c"]), 5)
        task = {"domain": "c", "topic": data["plans"]["c"][0]["topic"],
                "task_index": 0, "done": True}
        self.assertEqual(self.client.put("/api/study-plan/tasks", headers=headers,
                                         json=task).status_code, 200)

        retest, _, second = self.take(headers, all_correct=True, retest=True)
        self.assertTrue(retest["retest"])
        self.assertEqual((second["score"], second["change"]), (100, 100))
        self.assertTrue(all(t["improvement"] == 100 for t in second["topics"]))
        data = self.client.get("/api/progress", headers=headers).get_json()
        self.assertEqual(len(data["assessments"]), 2)
        self.assertEqual(data["plans"]["c"], [p for p in data["plans"]["c"]
                                              if p["level"] != "Strong"])
        history = self.client.get("/api/assessments", headers=headers).get_json()
        self.assertEqual(len(history["assessments"]), 2)
        self.assertEqual(self.client.post("/api/study-plan/c", headers=headers).status_code, 200)
        self.assertEqual(self.client.post("/api/study-plan/web", headers=headers).status_code, 404)

    def test_students_cannot_see_each_others_results(self):
        _, _, result = self.take(self.login(), all_correct=True)
        other = self.login("other@college.edu")
        res = self.client.get(f"/api/assessments/{result['id']}", headers=other)
        self.assertEqual(res.status_code, 404)

    def test_invalid_input(self):
        headers = self.login()
        post = lambda url, body: self.client.post(url, headers=headers, json=body).status_code
        self.assertEqual(post("/api/assessments/start", {"domain": "cobol"}), 404)
        self.assertEqual(post("/api/assessments/start", {"domain": ["c"]}), 404)
        quiz = self.client.post("/api/assessments/start", headers=headers,
                                json={"domain": "c"}).get_json()
        for answers in ([1], [9] * 10, "abc"):
            self.assertEqual(post("/api/assessments/submit",
                                  {"quiz_id": quiz["quiz_id"], "answers": answers}), 400)
        self.assertEqual(post("/api/predict", {"assessment_score": 500}), 400)
        self.assertEqual(post("/api/predict", []), 400)

    def test_prediction_comes_from_the_model(self):
        headers = self.login()
        send = {"assessment_score": 40, "correct_answers": 1, "total_questions": 2,
                "previous_accuracy": 50}
        out = self.client.post("/api/predict", headers=headers, json=send).get_json()
        import model
        self.assertEqual(out["prediction"], model.predict([out["features"]])[0])
        report = self.client.get("/api/model/evaluation", headers=headers).get_json()
        self.assertGreater(report["accuracy"], report["baseline_majority"])

    def test_demo_login_has_sample_data(self):
        res = self.client.post("/api/auth/demo", json={})
        headers = {"Authorization": "Bearer " + res.get_json()["token"]}
        data = self.client.get("/api/progress", headers=headers).get_json()
        self.assertEqual(len(data["assessments"]), 3)
        self.assertTrue(data["plans"]["c"])


if __name__ == "__main__":
    unittest.main()
