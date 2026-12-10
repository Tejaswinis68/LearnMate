"""Question bank access and the personalised recommendation engine.

The Decision Tree decides each topic's level and difficulty (see model.py).
This file turns those predictions into an ordered study plan.
"""
import json
from pathlib import Path
from urllib.parse import quote

BANK_PATH = Path(__file__).resolve().parent / "question_bank.json"
DOMAINS = {d["id"]: d for d in json.loads(BANK_PATH.read_text(encoding="utf-8"))["domains"]}
QUESTIONS = {q["id"]: q for d in DOMAINS.values() for q in d["questions"]}


def topic_info(domain_id, topic):
    return next(t for t in DOMAINS[domain_id]["topics"] if t["name"] == topic)


def resources(domain_id, topic):
    domain = DOMAINS[domain_id]
    react = domain_id == "web" and topic in ("React Basics", "Components", "Props and State")
    docs_title, docs_url = (("React documentation", "https://react.dev/learn") if react
                            else domain["docs"])
    search = quote(f"{domain['name']} {topic}")
    return [
        {"kind": "Video", "title": f"Video tutorials on {topic}",
         "url": f"https://www.youtube.com/results?search_query={search}%20tutorial"},
        {"kind": "Docs", "title": docs_title, "url": docs_url},
        {"kind": "Practice", "title": f"Practice problems on {topic}",
         "url": f"https://www.google.com/search?q={search}%20practice%20problems"},
    ]


def reason(item):
    """Explain a recommendation using the numbers the model was given."""
    text = (f"The model predicts {item['level']} "
            f"({round(item['confidence'] * 100)}% confidence). You answered "
            f"{item['correct']} of {item['total']} questions on this topic correctly "
            f"({round(item['accuracy'])}%), in an assessment where you scored "
            f"{item['assessment_score']}%.")
    if item["improvement"] is not None:
        change = round(item["improvement"])
        if change > 0:
            text += f" That is up {change} points on your previous attempt."
        elif change < 0:
            text += f" That is down {-change} points on your previous attempt."
        else:
            text += " That is unchanged from your previous attempt."
    return text


def build_plan(domain_id, latest_topics):
    """latest_topics: newest result for each assessed topic in one domain.
    Returns Weak and Average topics, hardest first."""
    needs_work = [t for t in latest_topics if t["level"] != "Strong"]
    needs_work.sort(key=lambda t: (t["level"] != "Weak", -t["difficulty"], t["accuracy"]))
    plan = []
    for priority, item in enumerate(needs_work, start=1):
        info = topic_info(domain_id, item["topic"])
        weak = item["level"] == "Weak"
        plan.append({
            "domain": domain_id,
            "topic": item["topic"],
            "level": item["level"],
            "priority": priority,
            "hours": (4 if item["difficulty"] >= 0.8 else 3) if weak else 1,
            "reason": reason(item),
            "tip": info["tip"],
            "tasks": info["tasks"],
            "resources": resources(domain_id, item["topic"]),
        })
    return plan
