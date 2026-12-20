import React, { useEffect, useRef, useState } from "react";
import { ShieldCheck, RefreshCw, X, Loader2 } from "lucide-react";

export interface OtpVerificationModalProps {
  open: boolean;
  heading: string;
  subtitle?: string;
  maskedEmail: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
  submitting?: boolean;
  resending?: boolean;
  errorMessage?: string;
  onVerify: (otp: string) => void;
  onResend: () => void;
  onBack?: () => void;
  onCancel: () => void;
  extraTopContent?: React.ReactNode;
}

const formatSeconds = (totalSeconds: number): string => {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
};

const OtpVerificationModal: React.FC<OtpVerificationModalProps> = ({
  open,
  heading,
  subtitle,
  maskedEmail,
  expiresInSeconds,
  cooldownSeconds,
  submitting = false,
  resending = false,
  errorMessage,
  onVerify,
  onResend,
  onBack,
  onCancel,
  extraTopContent,
}) => {
  const [digits, setDigits] = useState<string[]>(["", "", "", "", "", ""]);
  const [expiryLeft, setExpiryLeft] = useState<number>(expiresInSeconds);
  const [cooldownLeft, setCooldownLeft] = useState<number>(cooldownSeconds);
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    setDigits(["", "", "", "", "", ""]);
    setExpiryLeft(expiresInSeconds);
    setCooldownLeft(cooldownSeconds);
    const timer = setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 60);
    return () => clearTimeout(timer);
  }, [open, expiresInSeconds, cooldownSeconds, maskedEmail]);

  useEffect(() => {
    if (!open) return;
    const interval = setInterval(() => {
      setExpiryLeft((prev) => (prev > 0 ? prev - 1 : 0));
      setCooldownLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [open]);

  if (!open) return null;

  const otpValue = digits.join("");
  const isComplete = otpValue.length === 6 && /^\d{6}$/.test(otpValue);

  const handleDigitChange = (index: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    if (!cleaned) {
      setDigits((prev) => {
        const next = [...prev];
        next[index] = "";
        return next;
      });
      return;
    }

    if (cleaned.length > 1) {
      const nextDigits = ["", "", "", "", "", ""];
      cleaned
        .slice(0, 6)
        .split("")
        .forEach((ch, idx) => {
          nextDigits[idx] = ch;
        });
      setDigits(nextDigits);
      const focusIdx = Math.min(5, cleaned.length - 1);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    setDigits((prev) => {
      const next = [...prev];
      next[index] = cleaned;
      return next;
    });
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === "ArrowRight" && index < 5) {
      inputRefs.current[index + 1]?.focus();
    } else if (e.key === "Enter" && isComplete && !submitting) {
      e.preventDefault();
      onVerify(otpValue);
    } else if (e.key === "Escape" && !submitting) {
      e.preventDefault();
      onCancel();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    const next = ["", "", "", "", "", ""];
    pasted.split("").forEach((ch, idx) => {
      next[idx] = ch;
    });
    setDigits(next);
    const focusIdx = Math.min(5, pasted.length - 1);
    inputRefs.current[focusIdx]?.focus();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="otp-modal-heading"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1200,
        backgroundColor: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "440px",
          backgroundColor: "#ffffff",
          borderRadius: "16px",
          border: "1px solid #e2e8f0",
          boxShadow: "0 16px 40px rgba(15, 23, 42, 0.18)",
          padding: "24px",
          boxSizing: "border-box",
          fontFamily: "'Inter', 'Segoe UI', sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              aria-hidden="true"
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "10px",
                backgroundColor: "#eaf1f8",
                color: "#153f74",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <ShieldCheck size={22} strokeWidth={1.8} />
            </div>
            <div>
              <h2
                id="otp-modal-heading"
                style={{
                  margin: 0,
                  fontSize: "17px",
                  fontWeight: 700,
                  color: "#153f74",
                }}
              >
                {heading}
              </h2>
              <p
                style={{
                  margin: "2px 0 0 0",
                  fontSize: "13px",
                  color: "#475569",
                }}
              >
                {subtitle || "Enter the 6-digit verification code sent to:"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            aria-label="Cancel verification"
            style={{
              background: "transparent",
              border: "none",
              color: "#64748b",
              cursor: submitting ? "not-allowed" : "pointer",
              padding: "4px",
              borderRadius: "6px",
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div
          style={{
            backgroundColor: "#f8fafc",
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "8px 12px",
            marginBottom: "16px",
            fontSize: "13px",
            fontWeight: 600,
            color: "#0f172a",
            textAlign: "center",
            overflowWrap: "anywhere",
          }}
        >
          {maskedEmail}
        </div>

        {extraTopContent}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(6, minmax(0, 1fr))",
            gap: "8px",
            marginBottom: "14px",
          }}
        >
          {digits.map((digit, idx) => (
            <input
              key={idx}
              ref={(el) => {
                inputRefs.current[idx] = el;
              }}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete={idx === 0 ? "one-time-code" : "off"}
              maxLength={6}
              aria-label={`OTP digit ${idx + 1}`}
              value={digit}
              disabled={submitting}
              onChange={(e) => handleDigitChange(idx, e.target.value)}
              onKeyDown={(e) => handleKeyDown(idx, e)}
              onPaste={handlePaste}
              style={{
                width: "100%",
                height: "48px",
                textAlign: "center",
                fontSize: "20px",
                fontWeight: 700,
                color: "#0f172a",
                backgroundColor: "#ffffff",
                border: "1.5px solid #cbd5e1",
                borderRadius: "8px",
                boxSizing: "border-box",
              }}
            />
          ))}
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "12px",
            color: expiryLeft > 0 ? "#475569" : "#dc2626",
            marginBottom: "14px",
          }}
        >
          <span>
            {expiryLeft > 0
              ? `Code expires in ${formatSeconds(expiryLeft)}`
              : "OTP expired. Please resend a new code."}
          </span>
          <button
            type="button"
            onClick={onResend}
            disabled={cooldownLeft > 0 || resending || submitting}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              background: "transparent",
              border: "none",
              padding: 0,
              fontSize: "12px",
              fontWeight: 600,
              color:
                cooldownLeft > 0 || resending || submitting
                  ? "#94a3b8"
                  : "#153f74",
              cursor:
                cooldownLeft > 0 || resending || submitting
                  ? "not-allowed"
                  : "pointer",
            }}
          >
            <RefreshCw size={13} />
            {resending
              ? "Sending..."
              : cooldownLeft > 0
              ? `Resend in ${cooldownLeft}s`
              : "Resend OTP"}
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            style={{
              backgroundColor: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#b91c1c",
              borderRadius: "8px",
              padding: "8px 12px",
              fontSize: "12.5px",
              marginBottom: "14px",
            }}
          >
            {errorMessage}
          </div>
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            gap: "10px",
          }}
        >
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              disabled={submitting}
              style={{
                height: "40px",
                padding: "0 14px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                fontSize: "13px",
                fontWeight: 600,
                cursor: submitting ? "not-allowed" : "pointer",
                marginRight: "auto",
              }}
            >
              Back
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            style={{
              height: "40px",
              padding: "0 14px",
              borderRadius: "8px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#334155",
              fontSize: "13px",
              fontWeight: 600,
              cursor: submitting ? "not-allowed" : "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onVerify(otpValue)}
            disabled={!isComplete || submitting || expiryLeft === 0}
            style={{
              height: "40px",
              padding: "0 16px",
              borderRadius: "8px",
              border: "none",
              backgroundColor:
                !isComplete || submitting || expiryLeft === 0
                  ? "#94a3b8"
                  : "#153f74",
              color: "#ffffff",
              fontSize: "13px",
              fontWeight: 600,
              cursor:
                !isComplete || submitting || expiryLeft === 0
                  ? "not-allowed"
                  : "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
            }}
          >
            {submitting && <Loader2 size={15} className="animate-spin" />}
            {submitting ? "Verifying..." : "Verify OTP"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default OtpVerificationModal;
