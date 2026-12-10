# LearnMate: A Personalized Learning Platform
LEARNMATE WEBSITE URL:https://shimmering-kelpie-e1a44d.netlify.app/

**Discover Your Weakness. Strengthen Your Knowledge.**
By Team COGNIFY

LearnMate assesses programming knowledge, predicts which topics a student will
struggle with using a Decision Tree, builds a study plan and tracks improvement
through retests.

> **The ML model is trained on synthetic sample data, not real student records.**

## 1. Setup and run

You need Python 3.10 or newer. Open a terminal inside the `learnmate` folder.

Windows (PowerShell or Command Prompt):

```
python -m venv venv
venv\Scripts\activate
pip install -r backend/requirements.txt
python backend/train_model.py
python backend/app.py
```

macOS / Linux:

```
python3 -m venv venv
source venv/bin/activate
pip install -r backend/requirements.txt
python backend/train_model.py
python backend/app.py
```

Open **http://127.0.0.1:5000**. Do not double-click `index.html`; the page needs the
Flask server. Charts and web fonts load from the internet.

- If PowerShell refuses to activate the environment, use Command Prompt.
- If port 5000 is busy (common on macOS), run `PORT=5050 python3 backend/app.py`
  and open port 5050. In PowerShell: `$env:PORT=5050; python backend/app.py`.
- To start with an empty database, stop the server and delete `backend/learnmate.db`.

## 2. Sample students

| Email | Password | Sample results |
|---|---|---|
| demo@learnmate.app | Demo@123 | C (two attempts), Java |
| asha@learnmate.app | Asha@1234 | Web Development (two attempts) |
| ravi@learnmate.app | Ravi@1234 | Data Structures and Algorithms |

They are created when the app first starts. These accounts are for local testing only;
remove `seed_data` and the demo button before putting the app online.

## 3. Project structure

```
learnmate/
  frontend/   index.html, style.css, script.js
  backend/    app.py              REST API (Flask routes)
              services.py         quiz building, scoring, reading results
              database.py         SQLite tables
              model.py            loads the model and predicts
              train_model.py      builds the dataset, trains and evaluates
              recommendations.py  study plan from predictions
              seed_data.py        sample students
              question_bank.json  topics, questions, tips and tasks
              requirements.txt
  dataset/    student_performance.csv
  models/     decision_tree_model.pkl
  tests/      test_api.py
```

## 4. How it works

1. The browser asks Flask to start an assessment. Flask picks 5 topics with 2 questions
   each (10 questions) and keeps the answer key on the server.
2. The student submits. Flask scores it and builds 5 numbers for every topic.
3. The Decision Tree predicts Weak, Average or Strong, with probabilities.
4. `recommendations.py` orders topics by predicted difficulty and saves the plan.
5. The dashboard reads everything back from SQLite.

**Difficulty** = P(Weak) + 0.5 x P(Average). Higher means study it sooner.

**What is ML and what is not:** the level, confidence, difficulty and topic order come
from the model. Scoring, the overall score colour, study tips, tasks, resources and the
7-day schedule are ordinary rules and written content.

## 5. The machine learning model

| Feature | Meaning |
|---|---|
| assessment_score | Overall % of the assessment |
| topic_accuracy | % correct on the topic |
| incorrect_answers | Wrong or skipped answers on the topic |
| previous_accuracy | % last time (same as current on a first attempt) |
| improvement | Current minus previous |

**Dataset:** 6,000 synthetic rows. Each simulated student has a hidden "true mastery".
Quiz answers are drawn at random from it, and the label comes from the hidden value
(Weak below 0.50, Strong from 0.75). The model never sees the hidden value, so it must
estimate it from a short, noisy quiz. The rules are documented in `train_model.py`.

**Training:** 80/20 stratified train/test split, `DecisionTreeClassifier(max_depth=6,
min_samples_leaf=25)`, 5-fold cross-validation.

| Measure | Result |
|---|---|
| Test accuracy | 69.8% |
| 5-fold cross-validation | 68.3% |
| Baseline: fixed percentage thresholds | 66.2% |
| Baseline: always guess the most common class | 44.9% |

| Class | Precision | Recall | F1 |
|---|---|---|---|
| Weak | 0.80 | 0.81 | 0.80 |
| Average | 0.49 | 0.44 | 0.46 |
| Strong | 0.71 | 0.77 | 0.74 |

The **ML Model** page in the app shows these, the confusion matrix, feature importance
and the top of the tree.

**Reading the results honestly**
- The tree is only a little better than a simple threshold rule. Two questions per topic
  carry limited information, so no model can be very accurate here.
- "Average" is the hardest class because it sits between the other two.
- `incorrect_answers` and `improvement` get very little importance, because they can be
  worked out from the other features.
- A topic with 2 of 2 correct can still be predicted Average, for example after a weak
  earlier attempt. Two right answers are not strong proof of mastery.
- These figures describe synthetic data. They say nothing about real students.

## 6. REST API

All bodies are JSON. Routes marked * need `Authorization: Bearer <token>`.

| Method and route | Purpose |
|---|---|
| POST /api/auth/register, /login, /demo | Create an account or sign in |
| POST /api/auth/logout *, GET /api/auth/me * | End or check a session |
| GET /api/domains | Domains, topics, departments |
| POST /api/assessments/start * | `{"domain":"c","retest":false}` |
| POST /api/assessments/submit * | `{"quiz_id":"...","answers":[0,2,null, ...]}` |
| GET /api/assessments *, /api/assessments/<id> * | History and answer review |
| POST /api/predict * | Run the model on your own values |
| GET /api/predictions * | Latest prediction per topic |
| GET /api/study-plan *, POST /api/study-plan/<domain> * | Read or regenerate plans |
| PUT /api/study-plan/tasks * | Tick a practice task |
| GET /api/progress * | Data for dashboard and progress pages |
| GET /api/model/evaluation * | Evaluation results |

Example body for `/api/predict`:

```
{"assessment_score": 40, "correct_answers": 1, "total_questions": 2, "previous_accuracy": 50}
```

## 7. Database

`students`, `assessments`, `assessment_answers`, `topic_performance`, `ml_predictions`,
`study_recommendations`, plus `sessions` (logins), `quizzes` (answer keys) and
`completed_tasks`. Passwords are stored as salted hashes.

## 8. Tests

```
python -m unittest discover tests
```

## 9. Presentation guide

- **Problem:** students study everything equally and miss their weak topics.
- **Demo:** log in as the demo student, show the dashboard, take an assessment, open the
  study plan, retake it, then show Progress and the ML Model page.
- **Why a Decision Tree?** Its rules can be read and explained, and it needs no scaling.
- **Why limit the depth?** A very deep tree memorises the training data (over-fitting).
- **Precision vs recall:** of the topics called Weak, how many were Weak; and of the
  truly Weak topics, how many were found.
- **Is the data real?** No. It is synthetic. The next step is to collect real quiz
  results with consent and retrain.

## 10. Limits and next steps

- Runs on the Flask development server, for local use. Deployment would need a
  production server, HTTPS and login rate limiting.
- Accounts saved in the browser by the earlier prototype are not carried over.
- More questions per topic would make predictions much better.
