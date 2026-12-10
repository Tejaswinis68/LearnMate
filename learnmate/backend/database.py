"""SQLite connection and table definitions for LearnMate."""
import os
import sqlite3
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path(os.environ.get("LEARNMATE_DB") or Path(__file__).resolve().parent / "learnmate.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    department TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
);
-- Login tokens (only a hash of each token is stored).
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
);
-- A quiz that has been started. The answer key stays on the server.
CREATE TABLE IF NOT EXISTS quizzes (
    id TEXT PRIMARY KEY,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    items TEXT NOT NULL,
    is_retest INTEGER NOT NULL,
    submitted INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assessments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    taken_at TEXT NOT NULL,
    correct INTEGER NOT NULL,
    total INTEGER NOT NULL,
    score INTEGER NOT NULL,
    is_retest INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS assessment_answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL,
    topic TEXT NOT NULL,
    options TEXT NOT NULL,            -- JSON, in the order the student saw them
    correct_index INTEGER NOT NULL,
    selected_index INTEGER,           -- NULL = skipped
    is_correct INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS topic_performance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    topic TEXT NOT NULL,
    correct INTEGER NOT NULL,
    total INTEGER NOT NULL,
    accuracy REAL NOT NULL,
    previous_accuracy REAL,           -- NULL on the first attempt
    improvement REAL                  -- NULL on the first attempt
);
CREATE TABLE IF NOT EXISTS ml_predictions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_performance_id INTEGER NOT NULL REFERENCES topic_performance(id) ON DELETE CASCADE,
    predicted_level TEXT NOT NULL,
    confidence REAL NOT NULL,
    prob_weak REAL NOT NULL,
    prob_average REAL NOT NULL,
    prob_strong REAL NOT NULL,
    difficulty REAL NOT NULL,
    features TEXT NOT NULL,           -- JSON of the model inputs
    created_at TEXT NOT NULL
);
-- The current study plan. Rebuilt after every assessment.
CREATE TABLE IF NOT EXISTS study_recommendations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    assessment_id INTEGER NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    topic TEXT NOT NULL,
    level TEXT NOT NULL,
    priority INTEGER NOT NULL,
    hours INTEGER NOT NULL,
    reason TEXT NOT NULL,
    tip TEXT NOT NULL,
    tasks TEXT NOT NULL,              -- JSON list
    resources TEXT NOT NULL,          -- JSON list
    created_at TEXT NOT NULL
);
-- Practice tasks the student has ticked off.
CREATE TABLE IF NOT EXISTS completed_tasks (
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    topic TEXT NOT NULL,
    task_index INTEGER NOT NULL,
    PRIMARY KEY (student_id, domain, topic, task_index)
);
"""


@contextmanager
def connect():
    """Open a connection, commit on success, roll back on error, then close."""
    connection = sqlite3.connect(DB_PATH, timeout=10)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def init_db():
    with connect() as db:
        db.executescript(SCHEMA)
