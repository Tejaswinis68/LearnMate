"""Train LearnMate's Decision Tree and save it to models/decision_tree_model.pkl.

Run:  python backend/train_model.py                 (uses dataset/student_performance.csv)
      python backend/train_model.py --regenerate    (re-creates the dataset first)

IMPORTANT: the dataset is SYNTHETIC. No real student data was used.

How the dataset is built (one row = one student's attempt on one topic)
  1. Each simulated student gets a hidden "true mastery" of the topic (0 to 1).
  2. The student answers a few questions on it. Every answer is correct with a
     probability equal to the mastery, so short quizzes are noisy, as in real life.
  3. About 60% of rows also have an earlier attempt, when mastery was usually lower.
  4. The label comes from the HIDDEN mastery, which the model never sees:
       Weak < 0.50 <= Average < 0.75 <= Strong
The model therefore has to ESTIMATE real understanding from limited evidence.
"""
import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import cross_val_score, train_test_split
from sklearn.tree import DecisionTreeClassifier, export_text

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "dataset" / "student_performance.csv"
MODEL_PATH = ROOT / "models" / "decision_tree_model.pkl"

FEATURES = [
    "assessment_score",   # overall % of the whole assessment
    "topic_accuracy",     # % correct on this topic
    "incorrect_answers",  # wrong or skipped answers on this topic
    "previous_accuracy",  # % on this topic last time (same as now if first attempt)
    "improvement",        # topic_accuracy - previous_accuracy
]
TARGET = "performance_level"
CLASSES = ["Weak", "Average", "Strong"]
SEED = 42


def generate_dataset(rows=6000, seed=SEED):
    rng = np.random.default_rng(seed)
    records = []
    for i in range(rows):
        ability = rng.beta(2.2, 1.8)                                # general ability
        mastery = float(np.clip(ability + rng.normal(0, 0.25), 0, 1))  # this topic
        asked = int(rng.choice([2, 3, 4], p=[0.7, 0.2, 0.1]))
        correct = int(rng.binomial(asked, mastery))
        accuracy = round(100 * correct / asked, 1)
        # The 10-question score includes this topic's questions plus the others.
        others = 10 - asked
        score = round(100 * (correct + rng.binomial(others, ability)) / 10, 1)
        if rng.random() < 0.6:  # the student attempted this topic before
            before = float(np.clip(mastery - rng.normal(0.08, 0.10), 0, 1))
            previous = round(100 * rng.binomial(asked, before) / asked, 1)
        else:
            previous = accuracy
        label = "Weak" if mastery < 0.50 else "Average" if mastery < 0.75 else "Strong"
        records.append({
            "record_id": i + 1,
            "assessment_score": score,
            "topic_accuracy": accuracy,
            "incorrect_answers": asked - correct,
            "previous_accuracy": previous,
            "improvement": round(accuracy - previous, 1),
            TARGET: label,
        })
    return pd.DataFrame(records)


def threshold_rule(frame):
    """The old non-ML LearnMate rule, kept only as a baseline to compare against."""
    return np.where(frame["topic_accuracy"] < 60, "Weak",
                    np.where(frame["topic_accuracy"] < 80, "Average", "Strong"))


def train(regenerate=False, verbose=True):
    if regenerate or not DATA_PATH.exists():
        DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
        generate_dataset().to_csv(DATA_PATH, index=False)
    data = pd.read_csv(DATA_PATH)
    X, y = data[FEATURES], data[TARGET]
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, stratify=y, random_state=SEED)

    # A shallow tree with large leaves: easy to explain and hard to over-fit.
    model = DecisionTreeClassifier(max_depth=6, min_samples_leaf=25, random_state=SEED)
    model.fit(X_train, y_train)
    predicted = model.predict(X_test)

    majority = DummyClassifier(strategy="most_frequent").fit(X_train, y_train)
    cv = cross_val_score(model, X_train, y_train, cv=5)
    metrics = {
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "dataset": "Synthetic sample data (not real student records)",
        "total_rows": int(len(data)),
        "train_rows": int(len(X_train)),
        "test_rows": int(len(X_test)),
        "class_counts": {c: int((y == c).sum()) for c in CLASSES},
        "accuracy": float(accuracy_score(y_test, predicted)),
        "train_accuracy": float(model.score(X_train, y_train)),
        "cv_mean": float(cv.mean()),
        "cv_std": float(cv.std()),
        "baseline_majority": float(majority.score(X_test, y_test)),
        "baseline_threshold_rule": float(accuracy_score(y_test, threshold_rule(X_test))),
        "report": classification_report(y_test, predicted, labels=CLASSES, output_dict=True),
        "confusion_matrix": confusion_matrix(y_test, predicted, labels=CLASSES).tolist(),
        "classes": CLASSES,
        "feature_importance": dict(zip(FEATURES, map(float, model.feature_importances_))),
        "tree_depth": int(model.get_depth()),
        "tree_leaves": int(model.get_n_leaves()),
        "tree_rules": export_text(model, feature_names=FEATURES, max_depth=3),
    }

    MODEL_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "features": FEATURES, "metrics": metrics,
                 "sklearn_version": sklearn.__version__}, MODEL_PATH)

    if verbose:
        print("Dataset: SYNTHETIC sample data,", len(data), "rows")
        print(f"Train/test split: {len(X_train)}/{len(X_test)}")
        print(f"Test accuracy:            {metrics['accuracy']:.3f}")
        print(f"Train accuracy:           {metrics['train_accuracy']:.3f}")
        print(f"5-fold CV accuracy:       {cv.mean():.3f} +/- {cv.std():.3f}")
        print(f"Baseline (majority class): {metrics['baseline_majority']:.3f}")
        print(f"Baseline (threshold rule): {metrics['baseline_threshold_rule']:.3f}")
        print(classification_report(y_test, predicted, labels=CLASSES))
        print("Confusion matrix (rows = actual, columns = predicted)", CLASSES)
        print(np.array(metrics["confusion_matrix"]))
        print("Feature importance:", json.dumps(metrics["feature_importance"], indent=2))
        print("Saved model to", MODEL_PATH)
    return metrics


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--regenerate", action="store_true", help="rebuild the synthetic CSV")
    train(regenerate=parser.parse_args().regenerate)
