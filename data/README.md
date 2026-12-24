# Data input and verification

## Training candidate
Only `seed/Aceh_CLEANED_PROVISIONAL.csv` is the initial demo training candidate. It contains 26 pseudonymized actual secondary observations from Alghifari (2026), Appendix 2, PDF page 110; see the source definition (annual production) and `seed/seed_manifest.json`. The file is byte-for-byte identical to the cleaned candidate in `Paket_Data_RPL_Haykhal_v1.zip`.

The values and units are as reported. There is unresolved uncertainty about land-area scale and production definition. Do not call it a final agronomically verified dataset, alter numerical values, discard influential observations silently, or merge Riau. The app must disclose provisional quality. The owner must confirm use for demonstration and permission to publish before public deployment.

## Mapping

- respondent_id → observation code (not a predictor).
- tree_age_years → independent variable X1 (years).
- area_ha_as_reported → X2 (ha as reported).
- production_kg_per_year_as_reported → Y (kg/year as reported).

Names may be normalized by implementation; numerical values and the source definitions must not be silently changed. Preserve the original bytes/checksum and keep source values immutable.

## Provenance and validation

`provenance/` includes copies of source_manifest, cleaning_log, selection_matrix and data_dictionary from the original package. These records describe more than one candidate; they are not model inputs. The source PDF SHA-256 differs from the seed file SHA-256; verify each against the corresponding file.

`reference/` contains existing pilot coefficients, LOOCV metrics, and individual fold predictions for both candidates and sensitivity scenarios. For the main demo golden comparison filter **candidate=Aceh, scenario=all_rows** (and model=age_and_area for primary metrics). Keep baseline mean and area-only metrics for comparison. Reference CSV files are never read as runtime model coefficients, never used as training data, and never a way to hardcode results. The app trains and evaluates independently. For per-fold prediction matching use the original respondent ID. Do not exclude ACEH-024 merely to alter model performance.

The complete academic archive remains in the sibling `Private_Evidence/` folder outside the coding repo. It contains original PDFs, raw transcriptions, full audit, processing script, cleaned candidates, Excel and research report. Full source and raw evidence should not be uploaded into public Git/Vercel. Refer to `RPL_Data_Package/00_BACA_DULU.md` inside that archive when answering questions about data. New admin data belongs to a separate user dataset; use source metadata, compatible observation units and explicit actual-data provenance.
