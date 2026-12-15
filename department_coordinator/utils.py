import pandas as pd
import numpy as np

ALLOWED_EXTENSIONS = {"csv", "xlsx", "xls"}
MAX_UPLOAD_FILE_SIZE_MB = 10
MAX_UPLOAD_FILE_SIZE_BYTES = MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024


def allowed_file(filename):
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def validate_upload_file(file):
    """Validate uploaded file presence, extension, and 10 MB size limit."""
    if not file:
        return False, "No file provided. Please select a CSV or Excel file."
    filename = getattr(file, "name", "") or ""
    if not allowed_file(filename):
        return False, "Invalid file type. Allowed formats: CSV, XLSX, XLS."
    file_size = getattr(file, "size", 0) or 0
    if file_size > MAX_UPLOAD_FILE_SIZE_BYTES:
        return False, f"File exceeds the maximum allowed size of {MAX_UPLOAD_FILE_SIZE_MB} MB."
    return True, None


def validate_file(file):
    ok, _ = validate_upload_file(file)
    return ok


def importExcelAndReturnJSON(file):
    if hasattr(file, "seek"):
        file.seek(0)
    filename = file.name
    file_extension = filename.rsplit(".", 1)[1].lower()

    if file_extension == "csv":
        df = pd.read_csv(file)
    else:
        df = pd.read_excel(file)

    df = df.replace({np.nan: None})
    ld = len(df)
    require_data = []
    for i in range(ld):
        row_dict = df.iloc[i].to_dict()
        clean_dict = {str(k).strip().lower(): v for k, v in row_dict.items()}
        if any(v is not None and str(v).strip() != "" for v in clean_dict.values()):
            require_data.append(clean_dict)
    return require_data
