"""Loads the trained Decision Tree and turns quiz results into predictions."""
from functools import lru_cache

import joblib
import pandas as pd
import sklearn

from train_model import FEATURES, MODEL_PATH, train


@lru_cache(maxsize=1)
def load_bundle():
    """Load the saved model. Train it first if it is missing or was saved by a
    different scikit-learn version (pickle files are not portable across versions)."""
    try:
        bundle = joblib.load(MODEL_PATH)
        if bundle["sklearn_version"] != sklearn.__version__:
            raise ValueError("scikit-learn version changed")
    except Exception as error:  # missing, corrupt or incompatible file
        print(f"Training a new model ({error})")
        train(verbose=False)
        bundle = joblib.load(MODEL_PATH)
    return bundle


def evaluation():
    return load_bundle()["metrics"]


def build_features(assessment_score, correct, total, previous_accuracy=None):
    accuracy = round(100 * correct / total, 1)
    previous = accuracy if previous_accuracy is None else previous_accuracy
    return {
        "assessment_score": assessment_score,
        "topic_accuracy": accuracy,
        "incorrect_answers": total - correct,
        "previous_accuracy": previous,
        "improvement": round(accuracy - previous, 1),
    }


def predict(rows):
    """rows: list of feature dicts. Returns one prediction per row."""
    model = load_bundle()["model"]
    probabilities = model.predict_proba(pd.DataFrame(rows, columns=FEATURES))
    results = []
    for row_probabilities in probabilities:
        p = {name: float(value) for name, value in zip(model.classes_, row_probabilities)}
        level = max(p, key=p.get)
        results.append({
            "level": level,
            "confidence": round(p[level], 3),
            "probabilities": {k: round(v, 3) for k, v in p.items()},
            # 0 = easy for this student, 1 = very likely to struggle
            "difficulty": round(p.get("Weak", 0) + 0.5 * p.get("Average", 0), 3),
        })
    return results
