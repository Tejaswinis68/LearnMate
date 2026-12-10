"""Sample students for testing. Their results are invented, but they go through the
same scoring, ML prediction and study-plan code as real submissions.

Run:  python backend/seed_data.py
"""
from datetime import datetime, timedelta, timezone

import database
import recommendations as rec
from services import create_student, record_assessment

# email: (name, department, password, [(domain, days_ago, {topic: correct_of_2})])
SAMPLES = {
    "demo@learnmate.app": ("Demo Student", "B.Tech CSE", "Demo@123", [
        ("c", 16, {"Variables and Data Types": 1, "Loops": 1, "Arrays": 0,
                   "Pointers": 0, "Functions": 1}),
        ("c", 9, {"Variables and Data Types": 2, "Loops": 2, "Arrays": 0,
                  "Pointers": 0, "Functions": 1}),
        ("java", 5, {"Classes and Objects": 2, "Inheritance": 2, "Polymorphism": 1,
                     "Interfaces": 1, "Collections": 1}),
    ]),
    "asha@learnmate.app": ("Asha Verma", "BCA", "Asha@1234", [
        ("web", 12, {"HTML": 2, "CSS": 1, "JavaScript": 0, "DOM Manipulation": 1,
                     "API Integration": 0}),
        ("web", 3, {"HTML": 2, "CSS": 2, "JavaScript": 1, "DOM Manipulation": 2,
                    "API Integration": 1}),
    ]),
    "ravi@learnmate.app": ("Ravi Kumar", "B.Tech IT", "Ravi@1234", [
        ("dsa", 7, {"Arrays": 2, "Stacks": 2, "Trees": 1, "Graphs": 0, "Recursion": 1}),
    ]),
}


def ensure_sample_data(db):
    """Create any missing sample student. Returns the demo student."""
    for email, (name, department, password, attempts) in SAMPLES.items():
        if db.execute("SELECT 1 FROM students WHERE email = ?", (email,)).fetchone():
            continue
        student = create_student(db, name, email, department, password)
        for domain_id, days_ago, results in attempts:
            items, selected, remaining = [], [], dict(results)
            for q in rec.DOMAINS[domain_id]["questions"]:
                if q["topic"] not in results:
                    continue
                items.append({"id": q["id"], "order": [0, 1, 2, 3], "answer": q["answer"]})
                right = remaining[q["topic"]] > 0
                remaining[q["topic"]] -= 1
                selected.append(q["answer"] if right else (q["answer"] + 1) % 4)
            taken = datetime.now(timezone.utc) - timedelta(days=days_ago)
            record_assessment(db, student["id"], domain_id, items, selected, False,
                              taken.isoformat(timespec="milliseconds"))
    return db.execute("SELECT * FROM students WHERE email = ?",
                      ("demo@learnmate.app",)).fetchone()


if __name__ == "__main__":
    database.init_db()
    with database.connect() as connection:
        ensure_sample_data(connection)
    print("Sample students ready:")
    for email, sample in SAMPLES.items():
        print(f"  {email}  /  {sample[2]}")
