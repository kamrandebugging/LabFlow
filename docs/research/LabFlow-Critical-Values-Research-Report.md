# LabFlow Critical Values — Authentic Research Report (150 tests)

Date: 5 Dec 2026 · Source of test list: live `kamrandebugging/LabFlow` `backend/apps/platform/seeds.py` (118 standalone + 32 panel components = 150) · Adult (18+) thresholds only, matching LabFlow's seeded age band.

## Headline result

- **41 tests** get a numeric critical_low/critical_high seed (13 established + 28 commonly-used lab policy)
- **37 tests** are qualitative-alert only (positive/reactive is the alert; numeric seed would be wrong)
- **72 tests** have no established critical value in authentic lab policies — do NOT seed (inventing one would be a patient-safety and credibility problem)

There is no single CAP/AACC mandated numeric list: critical values are locally agreed lab policies. Every value below is taken from a real published policy/list (Mayo Clinic Laboratories, UCSF, NHS trusts / RCPath G158, peer-reviewed surveys) with the exact URL in the JSON/CSV dataset. A pathologist must sign off the final list before live patient use; thresholds must stay editable per tenant.

## Why the catalog shows 'No critical' today

`seeds.py::_seed_reference_ranges_for_test` hardcodes `critical_low: None, critical_high: None` for every range. The flagging engine already works (`value < critical_low` or `value > critical_high` → CRITICAL). Only the data is missing.

## The 41 seeded values (LabFlow units)

| Code | Test | Unit | Critical low | Critical high | Status | Source |
|---|---|---|---|---|---|---|
| ALT | Alanine Aminotransferase | U/L | — | 500 | commonly_used_lab_policy | Saratoga Hospital Laboratory Service Directory (Albany Med) |
| AMYLASE | Serum Amylase | U/L | — | 500 | commonly_used_lab_policy | Mount Sinai (MSSM) Critical Value Notification List |
| APTT | Activated Partial Thromboplastin Time (APTT) | sec | — | 100 | commonly_used_lab_policy | Pai et al., Am J Clin Pathol 2011 — Critical Values in the Coagulation |
| AST | Aspartate Aminotransferase | U/L | — | 500 | commonly_used_lab_policy | UHNM NHS Biochemistry Telephone Limits |
| BICARB | Serum Bicarbonate (HCO3) | mmol/L | 10 | 40 | established | Marshfield Labs (Sanford) Critical Value Policy |
| BILT | Bilirubin, Total | mg/dL | — | 15 | commonly_used_lab_policy | IFCC eJIFCC — Thomas, Critical Limits of Laboratory Results for Urgent |
| BS2PP | Blood Sugar 2 Hours Post-Prandial | mg/dL | 50 | 400 | established | Mayo Clinic Laboratories Critical Values / Semi-Urgent Results List |
| BSF | Blood Sugar (Fasting) | mg/dL | 50 | 400 | established | Mayo Clinic Laboratories Critical Values / Semi-Urgent Results List |
| BSR | Blood Sugar (Random) | mg/dL | 50 | 400 | established | Mayo Clinic Laboratories Critical Values / Semi-Urgent Results List |
| BT | Bleeding Time | min | — | 20 | commonly_used_lab_policy | Bay Area Hospital — Critical Values (Hematology Critical Results) |
| CA | Calcium (Total) | mg/dL | 6.5 | 13.0 | established | Mayo Clinic Laboratories Critical Values / Semi-Urgent Results List |
| CALCIUM | Serum Calcium (Total) | mg/dL | 6.5 | 13.0 | established | Mayo Clinic Laboratories Critical Values / Semi-Urgent Results List |
| CALCIUM_ION | Ionized Calcium | mmol/L | 0.8 | 1.55 | established | UCSF Clinical Laboratories Critical and Subcritical Values Policy |
| CHLORIDE | Serum Chloride | mmol/L | 80 | 120 | commonly_used_lab_policy | IFCC/Thomas critical limits and SUNY Downstate University Hospital LAB |
| CL | Chloride | mmol/L | 80 | 120 | commonly_used_lab_policy | IFCC/Thomas critical limits and SUNY Downstate University Hospital LAB |
| CORTISOL_AM | Serum Cortisol (Morning) | ug/dL | 1.8 | — | commonly_used_lab_policy | Edinburgh and Lothians Laboratory Medicine (NHS Lothian) Biochemistry  |
| CORTISOL_PM | Serum Cortisol (Evening) | ug/dL | 1.8 | — | commonly_used_lab_policy | Edinburgh and Lothians Laboratory Medicine (NHS Lothian) Biochemistry  |
| CPK | Creatine Kinase (CPK / CK Total) | U/L | — | 5000 | commonly_used_lab_policy | Barnsley Hospital NHS Critical Phoning Limits (RCPath 2017) |
| CREAT | Creatinine | mg/dL | — | 4.0 | commonly_used_lab_policy | Barnsley Hospital NHS Critical Phoning Limits (RCPath 2017) |
| CRP_QUANT | C-Reactive Protein (CRP Quantitative) | mg/L | — | 300 | commonly_used_lab_policy | Royal College of Pathologists G158 (Mar 2025) — communication of criti |
| FIBRINOGEN | Plasma Fibrinogen | mg/dL | 100 | — | established | Pai et al., Am J Clin Pathol 2011 — Critical Values in the Coagulation |
| FT4 | Free T4 | ng/dL | 0.39 | 3.11 | commonly_used_lab_policy | Edinburgh and Lothians Laboratory Medicine (NHS Lothian) Biochemistry  |
| HB | Haemoglobin | g/dL | 7.0 | 20.0 | established | UCSF Clinical Laboratories — Critical and Subcritical Values Policy (u |
| HCT | Haematocrit | % | 20 | 60 | commonly_used_lab_policy | J Bras Patol Med Lab 2014 — critical values list implementation, Table |
| IRON | Serum Iron | ug/dL | — | 350 | commonly_used_lab_policy | HealthPartners Laboratory Test Directory |
| K | Potassium | mmol/L | 2.5 | 6.0 | established | Mayo Clinic Laboratories Critical Values list |
| MAGNESIUM | Serum Magnesium | mg/dL | 1.0 | 4.5 | commonly_used_lab_policy | UCSF Clinical Laboratories |
| NA | Sodium | mmol/L | 120 | 160 | established | Mayo Clinic Laboratories Critical Values list |
| OGTT | Oral Glucose Tolerance Test (OGTT) | mg/dL | 50 | 400 | established | Mayo Clinic Laboratories Critical Values list (glucose) |
| PHOSPHORUS | Serum Phosphorus | mg/dL | 1.0 | — | established | Mayo Clinic Laboratories |
| PLT | Platelet Count | 10^3/uL | 50 | 1000 | commonly_used_lab_policy | Barnsley Hospital NHS Foundation Trust — Critical results (Haematology |
| PT_INR | Prothrombin Time (PT / INR) | sec | — | 37 | commonly_used_lab_policy | Pai et al., Am J Clin Pathol 2011 — Critical Values in the Coagulation |
| T4_TOTAL | Total T4 | ug/dL | 1.9 | 20 | commonly_used_lab_policy | Texas Department of State Health Services, South Texas Laboratory — Cr |
| TG | Triglycerides | mg/dL | — | 1000 | commonly_used_lab_policy | Northwestern Memorial Hospital notifiable values 2025 |
| TROPONIN_I | Troponin I (High Sensitivity) | ng/L | — | 14 | commonly_used_lab_policy | Stanford Health Care hs-TnI memo (Abbott Architect) |
| TROPONIN_T | Troponin T Quantitative | ng/mL | — | 0.014 | commonly_used_lab_policy | Manchester University NHS FT |
| TSH | TSH | mIU/L | — | 50 | commonly_used_lab_policy | Barnsley Hospital NHS Foundation Trust — Critical results (Barnsley an |
| UREA | Blood Urea | mg/dL | — | 180 | commonly_used_lab_policy | Manchester University NHS FT |
| URIC | Uric Acid | mg/dL | — | 13 | commonly_used_lab_policy | Thomas eJIFCC/IFCC peer-reviewed (CAP Q-Probes based) |
| VITD | Vitamin D 25-Hydroxy | ng/mL | — | 150 | commonly_used_lab_policy | Mayo Clinic Proceedings (Holick 2015) citing Endocrine Society Clinica |
| WBC | Total WBC Count | 10^3/uL | 2.0 | 30 | commonly_used_lab_policy | J Bras Patol Med Lab 2014 — critical values list implementation, Table |

Full verbatim source threshold, URL, unit conversion and inter-lab variation for every row: `critical-values-all-150.json` / `.csv`. Seed-only file for backend: `critical-values-seed-41.json`.

## Decisions that need Kamran / pathologist sign-off

1. **Creatinine high = 4.0 mg/dL** (NHS/RCPath outpatient phoning limit) vs inpatient panic lists 7.4–10. Outpatient diagnostic lab → 4.0 catches severe AKI earlier; known CKD/dialysis patients need repeat-alert suppression.
2. **CPK high = 5,000 U/L** (NHS) vs Mayo ≥10,000. Same outpatient logic.
3. **Platelet low = 50** (×10³/µL, NHS/ICSH mode) vs Mayo 40 / UCSF 25.
4. **WBC 2.0 / 30** (CAP/IFCC/NHS style) vs Mayo/UCSF high ≥100 with no low.
5. **Potassium high = 6.0 mmol/L** (Mayo/US) vs UK NHS 6.5.
6. **Troponin I 14 ng/L / Troponin T 0.014 ng/mL** = LabFlow's stated 99th-percentile URL placeholder. Real notification is assay- and sex-specific; verify analyser/manufacturer URL before live use, and add first-elevated-only suppression.
7. **Vitamin D high = 150 ng/mL** is a toxicity threshold (Endocrine Society via Mayo Clinic Proceedings), not a universal panic value — seed-with-caveat, pair with calcium.
8. **Bleeding Time high = 20 min** only valid if a standardised template method is actually used; BT/CT are obsolete in most modern labs.
9. **ALT/AST/Amylase high = 500 U/L**, **CRP high = 300 mg/L** (RCPath), **TG high = 1,000 mg/dL**, **iron high = 350 µg/dL**, **uric acid high = 13 mg/dL** are lab-policy alert limits, not life-threat panic values — label them as such in UI/docs.

## Qualitative-alert tests (37) — alert on positive, never numeric

AFB_SMEAR, BHCG, BLD_GRP, BLOOD_CS, BRUCELLA, CMV_IGM, COVID_PCR, DCT, DENGUE_IGM, DENGUE_NS1, GRAM_STAIN, HBSAG, HB_ELECT, HCV_AB, HIV_AB, HPYLORI_AB, HPYLORI_AG, HSV_1_2_IGM, HVS_CS, ICT_COOMBS, ICT_MP, KOH_MOUNT, MP_SMEAR, PERIPH_SMEAR, PUS_CS, RUBELLA_IGM, SPUTUM_CS, STOOL_CS, STOOL_OB, STOOL_RE, THROAT_CS, TOXO_IGM, TPHA, TYPHIDOT, URINE_CS, VDRL, WIDAL

True phone-immediately criticals among these: positive blood culture (first bottle), AFB smear positive, malaria positive, blasts/microorganisms on peripheral film. Others are significant-result notifications (HIV/HBsAg/anti-HCV reactive, dengue NS1/IgM, rubella/toxo/CMV IgM in pregnancy, VDRL/TPHA, etc.). LabFlow needs a qualitative alert type separate from numeric criticals; today these show a misleading '0–0 ⚠ No critical'.

## Do-not-seed tests (72) — no established critical exists

ACTH, AFP, ALB, ALP, AMH, ANA, ANTI_CCP, ANTI_DSDNA, ANTI_TG, ANTI_TPO, ASO, BILD, CA125, CA153, CA199, CEA, CHOL, CKMB, CMV_IGG, CREAT_CLEARANCE, CT, C_PEPTIDE, DDIMER, DENGUE_IGG, EOS, ESR, ESTRADIOL, FERRITIN, FOLATE, FSH, FT3, G6PD, GGT, HBA1C, HBV_DNA_PCR, HCV_RNA_PCR, HDL, HS_CRP, IGE_TOTAL, INSULIN_FAST, LDH, LDL, LH, LIPASE, LYMPH, MCH, MCHC, MCV, MONO, NEUT, PROBNP, PROGESTERONE, PROLACTIN, PSA_FREE, PSA_TOTAL, PTH, RA_FACTOR, RBC, RETIC, RUBELLA_IGG, SEMEN_ANALYSIS, T3_TOTAL, TESTO_FREE, TESTO_TOT, TIBC, TOXO_IGG, TP, URE, URINE_MICROALB, URINE_PROTEIN_24H, VITB12, VLDL

Includes ACTH, AFP and all tumor markers, most hormones, autoantibodies, lipids except TG, HbA1c, ESR, MCV/MCH/MCHC, differential %, D-dimer, viral loads, urine protein/microalbumin categories, semen analysis. Abnormal (outside reference range) still flags LOW/HIGH — it just is not a panic call. CDC NHANES manuals state explicitly 'No critical call values exist' for several of these.

## LabFlow data problems found during research

1. **Duplicate tests:** CA = CALCIUM, CL = CHLORIDE (chloride reference ranges also disagree: 98–107 vs 96–106). Merge/deprecate one of each.
2. **PT_INR unit is 'sec'** — that is PT seconds (seeded critical 37 sec). INR is a ratio (critical ≥5.0). Split into PT (sec) + INR (ratio); until then INR results have no critical protection.
3. **Differential % vs absolute counts:** NEUT/LYMPH/MONO/EOS stored as %; labs flag absolute counts, above all ANC ≤0.5×10³/µL. LabFlow cannot detect severe neutropenia today (WBC 1.0 + NEUT 40% = ANC 0.4 looks 'normal'). Add computed absolute counts.
4. **URE (Urine R/E)** reduced to single pH 4.5–8.0 — protein/glucose/ketones/microscopy cannot be entered.
5. **SEMEN_ANALYSIS** has a female range (nonsense), WHO 2010 limit 15 (2021 = 16 mil/mL), and one field cannot hold volume/motility/morphology.
6. **URINE_MICROALB mg/L** spot concentration cannot map to KDIGO ACR mg/g — remodel to ACR.
7. **Qualitative tests stored as numeric 0–0** ranges; **HB_ELECT single %** cannot hold Hb fractions; **G6PD range** differs from Mayo (verify kit); **D-dimer FEU vs DDU** unstated; **HCT duplicates HB** (≈3×, expect double alerts).
8. **Pregnancy:** fibrinogen maternity action level <200 mg/dL (double the seeded 100); beta-hCG/progesterone/estradiol physiologically high — fixed panic numbers would be wrong. All seeded values are adult non-pregnant defaults.

## How to seed (backend, no manual entry)

Two parts are both required:
1. **New tenants:** add a `CRITICAL_VALUES` dict (from `critical-values-seed-41.json`) to `backend/apps/platform/seeds.py` and pass critical_low/high into `_seed_reference_ranges_for_test` instead of hardcoded None.
2. **Existing tenants** (sampleslab/ahad/demo_lhr etc.): seeds.py will NOT update them (`get_or_create`). Run an idempotent management command (e.g. `seed_critical_values`) that, per tenant schema, supersedes each active adult range row via `CatalogService.supersede_reference_range` (same path as API `PATCH /api/v1/tests/{id}/ranges/{range_id}`, Owner/Pathologist only, audit-logged, history preserved) setting only critical_low/high. Dry-run mode first, report counts, skip tests already set / locally customised.
API-only alternative: script the same PATCH calls per tenant with an Owner token — works, but the management command is cleaner, auditable and covers all tenants in one run.
