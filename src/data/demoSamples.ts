export interface DemoSamplePhoto {
  id: string;
  label: string;
  shortLabel: string;
  hint: string;
  imageUrl: string;
  defaultRoadContext: 'municipal' | 'highway';
}

export const DEMO_SAMPLE_PHOTOS: DemoSamplePhoto[] = [
  {
    id: 'pothole-rain',
    label: 'Rain-filled asphalt pothole',
    shortLabel: 'Pothole',
    hint: 'PWD / NHAI test case',
    imageUrl: '/src/assets/images/sample_pothole_india_1796621901423.jpg',
    defaultRoadContext: 'municipal',
  },
  {
    id: 'water-main',
    label: 'Burst roadside water pipe',
    shortLabel: 'Water Leak',
    hint: 'Jal Board test case',
    imageUrl: '/src/assets/images/sample_water_leak_india_1796621903576.jpg',
    defaultRoadContext: 'municipal',
  },
  {
    id: 'garbage-pile',
    label: 'Overflowing municipal bin',
    shortLabel: 'Garbage',
    hint: 'Swachhata test case',
    imageUrl: '/src/assets/images/sample_garbage_dump_india_1796621904254.jpg',
    defaultRoadContext: 'municipal',
  },
  {
    id: 'streetlight-tilt',
    label: 'Tilted streetlight & loose wire',
    shortLabel: 'Streetlight',
    hint: 'DISCOM test case',
    imageUrl: '/src/assets/images/sample_streetlight_india_1796621904018.jpg',
    defaultRoadContext: 'municipal',
  },
];

export interface VivaCard {
  id: number;
  topic: 'Capstone & DT' | 'Linear Regression' | 'Evaluation Metrics' | 'Data & APIs' | 'Ethics & Limits';
  question: string;
  answer: string;
}

export const VIVA_QA_CARDS: VivaCard[] = [
  {
    id: 1,
    topic: 'Capstone & DT',
    question: 'Why did you use Regression instead of only Classification?',
    answer:
      'In the Class 11 AI Capstone textbook, Classification only answers "Which category?" (e.g., Pothole vs. Garbage). That is too simple because a tiny 15 cm pothole and a deep 2-meter waterlogged crater get the exact same label. Regression answers "How much or how many?"—predicting continuous Severity Score (0–100), Repair Cost (₹ INR), and Repair Time (hours) so officers can budget and prioritize scientifically.',
  },
  {
    id: 2,
    topic: 'Capstone & DT',
    question: 'Which UN Sustainable Development Goals (SDGs) does Adarsh support?',
    answer:
      'Primarily SDG 11 (Sustainable Cities and Communities) for safer roads and faster urban repairs, supported by SDG 9 (Industry, Innovation and Infrastructure) for resilient maintenance planning, and SDG 6 (Clean Water and Sanitation) for water pipe leaks, drainage, and Swachhata waste reporting.',
  },
  {
    id: 3,
    topic: 'Capstone & DT',
    question: 'Before starting an AI project, what is the first fundamental question from our book?',
    answer:
      '"Is there a pattern?" If no repeating pattern exists in the data, AI cannot solve the problem. In Adarsh, there is a clear upward pattern: larger defect area, deeper cracks, standing water, and higher traffic exposure consistently increase severity and repair cost, while shortening safe resolution deadlines.',
  },
  {
    id: 4,
    topic: 'Capstone & DT',
    question: 'What are the 5 stages of Design Thinking used in Adarsh?',
    answer:
      '1. Empathize (4-quadrant Empathy Map of an Indian commuter facing daily road defects), 2. Define (5W1H Problem Canvas & clear problem statement), 3. Ideate (brainstorming solutions and choosing photo-to-regression), 4. Prototype (building this working web app), and 5. Test (80/20 Train–Test evaluation plus logging actual repair costs to refine predictions).',
  },
  {
    id: 5,
    topic: 'Capstone & DT',
    question: 'Explain Problem Decomposition in your project.',
    answer:
      'Problem Decomposition breaks a huge complex problem ("slow civic maintenance") into 4 smaller, manageable units: (1) Photo capture & resizing, (2) Extracting numeric visual features X, (3) Running Linear Regression to predict continuous targets Y, and (4) Pinning the location on Google Maps with verified Indian helpline routing.',
  },
  {
    id: 6,
    topic: 'Capstone & DT',
    question: 'Name the 5 predictive analysis questions in Unit 4.',
    answer:
      '1. Which category? (Classification — used only as a helper tag here), 2. How much or how many? (Regression — our primary model!), 3. Which group? (Clustering — future hotspot grouping), 4. Is this unusual? (Anomaly Detection — rejecting non-civic photos), and 5. Which option should be taken? (Recommendation — immediate safety steps & helpline).',
  },
  {
    id: 7,
    topic: 'Linear Regression',
    question: 'What is Simple Linear Regression? Write its formula.',
    answer:
      'Simple Linear Regression models the linear relationship between ONE independent variable (x) and ONE continuous dependent variable (y) using a straight Line of Best Fit: y = mx + c, where m is the slope (how much y changes when x increases by 1 unit) and c is the y-intercept (predicted y when x = 0).',
  },
  {
    id: 8,
    topic: 'Linear Regression',
    question: 'How is Multiple Linear Regression different from Simple Linear Regression?',
    answer:
      'Instead of relying on just one input x, Multiple Linear Regression combines several independent variables together: y = b₀ + b₁x₁ + b₂x₂ + … + b₇x₇. In Adarsh, using all 7 features (area, depth, structural damage, safety risk, traffic, highway status, and moisture) gives a much higher R² and lower RMSE than any single feature alone.',
  },
  {
    id: 9,
    topic: 'Linear Regression',
    question: 'Name your Independent Variables (X) and Dependent Variables (Y).',
    answer:
      'Our 7 Independent Variables (X / features) are: area (m²), depth (cm), structural damage (0–100), public safety risk (0–100), traffic level (0–100), National Highway indicator (0 or 1), and water/moisture level (%). Our 3 Dependent Variables (Y / targets) are: Severity Score (0–100), Estimated Repair Cost (₹ INR), and Target Repair Time / SLA (hours).',
  },
  {
    id: 10,
    topic: 'Linear Regression',
    question: 'How does the computer find the "Line of Best Fit"?',
    answer:
      'Using the Ordinary Least Squares (OLS) method. It calculates the vertical error (residual = actual y − predicted ŷ) for every training point, squares each error so positives and negatives do not cancel out, and finds the exact slope and intercept values that minimize the sum of squared errors.',
  },
  {
    id: 11,
    topic: 'Linear Regression',
    question: 'Why does the slope for Repair Time (SLA) turn negative for Safety Risk?',
    answer:
      'That is an inverse (negative) correlation! Fix Time (SLA) is the target deadline ("fix within X hours"). When Public Safety Risk increases, the municipal crew must fix the hazard FASTER, so the deadline drops—for example from 48 hours for a minor lane patch down to 8–12 hours for a deep flooded pothole, or 2–4 hours for a live electrical wire.',
  },
  {
    id: 12,
    topic: 'Linear Regression',
    question: 'Why can’t Linear Regression directly read raw JPEG pixels?',
    answer:
      'Linear Regression needs structured numerical features (tables of x₁, x₂, …). So Adarsh uses a two-stage pipeline: Stage 1 uses a pre-trained multimodal vision model (Gemini) to extract the 7 physical measurements from the photograph; Stage 2 passes those 7 numbers into our own Linear Regression model.',
  },
  {
    id: 13,
    topic: 'Evaluation Metrics',
    question: 'Why do we split data into Training Set and Testing Set?',
    answer:
      'If we test a model on the exact same rows it trained on, it could just memorize answers (overfitting) and look falsely accurate. Splitting 80% for training and keeping 20% unseen for testing measures how well our regression model generalizes to brand-new civic reports.',
  },
  {
    id: 14,
    topic: 'Evaluation Metrics',
    question: 'What is the difference between MAE, MSE, and RMSE?',
    answer:
      'MAE (Mean Absolute Error) averages |y − ŷ| and treats every error equally in original units. MSE (Mean Squared Error) squares errors (y − ŷ)² so big mistakes get punished heavily, though the unit becomes squared (e.g., ₹²). RMSE takes the square root of MSE—bringing it back to original units (₹, hrs, pts) while still penalizing large errors.',
  },
  {
    id: 15,
    topic: 'Evaluation Metrics',
    question: 'What does R² Score (Coefficient of Determination) tell us?',
    answer:
      'R² ("R-squared" or Goodness of Fit) measures how closely our regression line fits real unseen data on a scale up to 1.0 (100%). Formula: R² = 1 − (SS_res / SS_tot). For example, R² = 0.90 means 90% of the variation in actual repair cost or severity is explained by our 7 input features, and only 10% is random real-world noise. R² = 0 means the model is no better than just guessing the average every time. In Adarsh, fitting separate OLS models per defect category lifts cost R² from ~0.49 (pooled) to ~0.88–0.98!',
  },
  {
    id: 16,
    topic: 'Data & APIs',
    question: 'Which APIs and data sources did you actually use? (Be honest!)',
    answer:
      'Four real components: (1) Gemini API (gemini-4-hydrogen) via our Express backend to extract the 7 numeric features from photos, (2) Google Maps Platform (Maps JS API, Places API New, and server-side Geocoding REST API) for pinning & addresses, (3) Verified static Indian helpline directory (112, 1033, 1912, 1969, 101, 108, 1077), and (4) A transparent 210-row calibrated CSV dataset (30 rows × 7 civic categories) modeled on realistic Indian municipal rates for training our category-specific Linear Regression equations, stored alongside reports in browser localStorage.',
  },
  {
    id: 17,
    topic: 'Data & APIs',
    question: 'Why did you use a calibrated sample dataset and separate category models?',
    answer:
      'Indian municipalities do not publish a single free live API containing matched photo measurements, itemized final repair bills, and exact fix hours. So for our Class 11 prototype we built a transparent, downloadable 210-row calibrated dataset (30 rows per category). Fitting one pooled line for everything would wrongly price a 10 m² garbage pile like a 10 m² asphalt crater; segmenting OLS by defect category keeps costs realistic (₹400–₹4,500 for waste vs ₹1,200–₹22,000 for potholes) and jumps R² above 0.88!',
  },
  {
    id: 18,
    topic: 'Ethics & Limits',
    question: 'What are the ethical concerns and real-world limitations of Adarsh?',
    answer:
      'Key limits: poor night lighting, camera zoom/angle distortion affecting estimated area/depth, and privacy if pedestrian faces or vehicle plates appear in photos. Ethically, our AI only suggests cost/priority estimates—a qualified human municipal engineer must inspect and verify before public taxpayer money is spent. Also, emergency phone numbers are hardcoded so AI never hallucinates a fake number.',
  },
];

export const PYTHON_SKLEARN_SNIPPET = `# Adarsh — Equivalent CBSE Class 11 Python (scikit-learn) Script
# Download 'adarsh_civic_regression_dataset.csv' above and place it in the same folder.

import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score

# 1. Data Acquisition (Load 210-row CSV: 30 rows × 7 categories)
df = pd.read_csv("adarsh_civic_regression_dataset.csv")

# Optional: Filter to one category (e.g. "pothole", "garbage_dump", "water_leak")
# so waste removal is NOT priced using asphalt-pothole rates!
df_cat = df[df["category"] == "pothole"]

# 2. Define Independent Variables (X) and Dependent Variable (y)
feature_cols = [
    "area_sqm",
    "depth_cm",
    "structural_damage",
    "public_safety_risk",
    "traffic_exposure",
    "is_highway",
    "water_presence_pct",
]
X = df_cat[feature_cols]
y = df_cat["repair_cost_inr"]  # Switch to "severity_score" or "sla_hours"

# 3. Train-Test Split (80% Training, 20% Testing)
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.20, random_state=42
)

# 4. Modelling (Fit Multiple Linear Regression)
model = LinearRegression()
model.fit(X_train, y_train)

print("Intercept (b0):", round(model.intercept_, 3))
for col, coef in zip(feature_cols, model.coef_):
    print(f"  {col:22s}: {coef:+.4f}")

# 5. Evaluation on Unseen Test Data
y_pred = model.predict(X_test)
mae = mean_absolute_error(y_test, y_pred)
mse = mean_squared_error(y_test, y_pred)
rmse = np.sqrt(mse)
r2 = r2_score(y_test, y_pred)

print(f"\\nMAE  : {mae:.2f}")
print(f"MSE  : {mse:.2f}")
print(f"RMSE : {rmse:.2f}")
print(f"R²   : {r2:.4f} ({r2 * 100:.1f}% variance explained)")`;

export const EMPATHY_MAP = {
  says: [
    '"Nobody tells me which department fixes this broken pipe."',
    '"This pothole has been growing since last monsoon."',
    '"I called one helpline and got redirected three times."',
  ],
  thinks: [
    'Will my complaint even get seen before someone gets hurt?',
    'Is this a city road (PWD) or a National Highway (NHAI)?',
    'Reporting online forms takes too long while commuting.',
  ],
  does: [
    'Snaps a quick phone photo while stuck near the damaged spot.',
    'Swerves around waterlogged potholes on two-wheelers.',
    'Often gives up reporting because forms ask too many fields.',
  ],
  feels: [
    'Frustrated by recurring damage and unclear responsibility.',
    'Anxious riding past loose streetlight wires in the rain.',
    'Relieved when given a fast estimate, clear helpline, and tracking ID.',
  ],
};

export const FIVE_W_ONE_H = [
  { key: 'Who', detail: 'Daily urban commuters, pedestrians, residents, and local Indian municipal engineering teams.' },
  { key: 'What', detail: 'Unquantified civic defects (potholes, pipe leaks, waste piles, broken streetlights) without severity, budget, or repair-time estimates.' },
  { key: 'Where', detail: 'Indian municipal streets, neighbourhood lanes, footpaths, drainage channels, and National Highway corridors.' },
  { key: 'When', detail: 'Year-round during daily commutes, spiking sharply during heavy monsoon rainfall and evening low-visibility hours.' },
  { key: 'Why', detail: 'Simple category labels ("Pothole") cannot tell engineers how severe a fault is, how much budget (₹) to allocate, or how urgently to send a crew.' },
  { key: 'How', detail: 'Extract 7 numeric measurements from one photo via vision AI, then run Linear Regression to predict Severity, Cost (₹), and Repair Time (hrs).' },
];

export const PREDICTIVE_QUESTIONS = [
  {
    q: 'How much or how many?',
    technique: 'Regression',
    role: 'Primary Model',
    active: true,
    example: 'How severe (0–100)? How much repair cost (₹)? How many hours to fix?',
  },
  {
    q: 'Which category?',
    technique: 'Classification',
    role: 'Helper Routing Tag',
    active: false,
    example: 'Pothole vs. Water Leak vs. Streetlight — used only to choose PWD, Jal Board, or DISCOM.',
  },
  {
    q: 'Is this unusual?',
    technique: 'Anomaly / Gate Check',
    role: 'Input Filter',
    active: false,
    example: 'Detects irrelevant uploads (selfies, indoor objects) so they do not enter the queue.',
  },
  {
    q: 'Which option should be taken?',
    technique: 'Recommendation',
    role: 'Citizen Safety Action',
    active: false,
    example: 'Immediate safety precautions and the verified national helpline to call.',
  },
  {
    q: 'Which group?',
    technique: 'Clustering',
    role: 'Future Scope',
    active: false,
    example: 'Grouping nearby high-severity city defects into combined ward maintenance zones.',
  },
];
