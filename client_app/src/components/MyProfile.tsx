import React, { useState } from "react";
import { useAtomValue } from "jotai";
import {
  Shield,
  Mail,
  BadgeCheck,
  Pencil,
  Lock,
  X,
  Loader2,
  Eye,
  EyeOff,
} from "lucide-react";
import toast from "react-hot-toast";
import { authAtom } from "@/authAtom";
import { Capitalize, getCookie } from "@/utils";
import { SERVER_URL } from "@/constant";
import { apiFetch } from "@/lib/api";
import OtpVerificationModal from "./OtpVerificationModal";

type EmailFlowStep =
  | "idle"
  | "password"
  | "otp_current"
  | "enter_new_email"
  | "otp_new";

type PasswordFlowStep =
  | "idle"
  | "password"
  | "otp"
  | "enter_new_password";

const postSecurityApi = async (path: string, body: Record<string, unknown>) => {
  const res = await apiFetch(path, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken": getCookie("csrftoken") || "",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || data?.detail || "Request failed.");
  }
  return data;
};

const MyProfile: React.FC = () => {
  const authUser = useAtomValue(authAtom);

  const displayName = (authUser?.full_name || authUser?.email || "User").trim();
  const displayEmail = (authUser?.email || "—").trim();
  const displayRole = authUser?.role ? Capitalize(authUser.role) : "—";
  const isStudent = authUser?.role === "student";

  // Change Email flow state
  const [emailStep, setEmailStep] = useState<EmailFlowStep>("idle");
  const [emailCurrentPwd, setEmailCurrentPwd] = useState("");
  const [emailChallengeId, setEmailChallengeId] = useState("");
  const [emailCurrentAuthToken, setEmailCurrentAuthToken] = useState("");
  const [emailMasked, setEmailMasked] = useState("");
  const [emailExpiry, setEmailExpiry] = useState(300);
  const [emailCooldown, setEmailCooldown] = useState(60);
  const [newEmailInput, setNewEmailInput] = useState("");
  const [emailNewChallengeId, setEmailNewChallengeId] = useState("");
  const [emailError, setEmailError] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);

  // Change Password flow state
  const [pwdStep, setPwdStep] = useState<PasswordFlowStep>("idle");
  const [pwdCurrentPwd, setPwdCurrentPwd] = useState("");
  const [pwdChallengeId, setPwdChallengeId] = useState("");
  const [pwdAuthToken, setPwdAuthToken] = useState("");
  const [pwdMasked, setPwdMasked] = useState("");
  const [pwdExpiry, setPwdExpiry] = useState(300);
  const [pwdCooldown, setPwdCooldown] = useState(60);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showEmailCurPwd, setShowEmailCurPwd] = useState(false);
  const [showPwdCur, setShowPwdCur] = useState(false);
  const [showPwdNew, setShowPwdNew] = useState(false);
  const [showPwdConfirm, setShowPwdConfirm] = useState(false);
  const [pwdError, setPwdError] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);

  const pwdLengthOk = newPassword.length >= 15;
  const pwdHasUpper = /[A-Z]/.test(newPassword);
  const pwdHasLower = /[a-z]/.test(newPassword);
  const pwdHasNumOrSym = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(newPassword);
  const pwdStrengthScore =
    (pwdLengthOk ? 1 : 0) +
    (pwdHasUpper ? 1 : 0) +
    (pwdHasLower ? 1 : 0) +
    (pwdHasNumOrSym ? 1 : 0);

  const resetEmailFlow = async (cancelServerChallenge = true) => {
    const activeId = emailNewChallengeId || emailChallengeId;
    if (cancelServerChallenge && activeId) {
      postSecurityApi("/auth/api/profile/otp/cancel/", {
        challenge_id: activeId,
      }).catch(() => {});
    }
    setEmailStep("idle");
    setEmailCurrentPwd("");
    setEmailChallengeId("");
    setEmailCurrentAuthToken("");
    setEmailMasked("");
    setNewEmailInput("");
    setEmailNewChallengeId("");
    setEmailError("");
    setEmailBusy(false);
  };

  const resetPasswordFlow = async (cancelServerChallenge = true) => {
    if (cancelServerChallenge && pwdChallengeId) {
      postSecurityApi("/auth/api/profile/otp/cancel/", {
        challenge_id: pwdChallengeId,
      }).catch(() => {});
    }
    setPwdStep("idle");
    setPwdCurrentPwd("");
    setPwdChallengeId("");
    setPwdAuthToken("");
    setPwdMasked("");
    setNewPassword("");
    setConfirmPassword("");
    setPwdError("");
    setPwdBusy(false);
  };

  // ── Change Email handlers ──
  const handleEmailVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emailBusy) return;
    setEmailError("");
    setEmailBusy(true);
    try {
      const data = await postSecurityApi("/auth/api/profile/verify-password/", {
        flow: "CHANGE_EMAIL",
        current_password: emailCurrentPwd,
      });
      setEmailCurrentPwd("");
      setEmailChallengeId(data.challenge_id);
      setEmailMasked(data.masked_email);
      setEmailExpiry(data.expires_in_seconds || 300);
      setEmailCooldown(data.cooldown_seconds || 60);
      setEmailStep("otp_current");
    } catch (err: any) {
      setEmailError(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyCurrentEmailOtp = async (otp: string) => {
    if (emailBusy) return;
    setEmailError("");
    setEmailBusy(true);
    try {
      const data = await postSecurityApi("/auth/api/profile/otp/verify/", {
        challenge_id: emailChallengeId,
        purpose: "CHANGE_EMAIL_CURRENT",
        otp,
      });
      setEmailCurrentAuthToken(data.auth_token);
      setEmailStep("enter_new_email");
    } catch (err: any) {
      setEmailError(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const handleResendCurrentEmailOtp = async () => {
    if (emailBusy) return;
    setEmailError("");
    setEmailBusy(true);
    try {
      const data = await postSecurityApi("/auth/api/profile/otp/resend/", {
        challenge_id: emailChallengeId,
        purpose: "CHANGE_EMAIL_CURRENT",
      });
      setEmailChallengeId(data.challenge_id);
      setEmailMasked(data.masked_email);
      setEmailExpiry(data.expires_in_seconds || 300);
      setEmailCooldown(data.cooldown_seconds || 60);
      toast.success("A new OTP has been sent to your registered email.");
    } catch (err: any) {
      setEmailError(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const handleRequestNewEmailOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emailBusy) return;
    setEmailError("");
    setEmailBusy(true);
    try {
      const data = await postSecurityApi(
        "/auth/api/profile/change-email/request-new/",
        {
          current_challenge_id: emailChallengeId,
          current_auth_token: emailCurrentAuthToken,
          new_email: newEmailInput.trim(),
        }
      );
      setEmailNewChallengeId(data.challenge_id);
      setEmailMasked(data.masked_email);
      setEmailExpiry(data.expires_in_seconds || 300);
      setEmailCooldown(data.cooldown_seconds || 60);
      setEmailStep("otp_new");
    } catch (err: any) {
      setEmailError(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const handleVerifyNewEmailOtpAndConfirm = async (otp: string) => {
    if (emailBusy) return;
    setEmailError("");
    setEmailBusy(true);
    try {
      const verifyData = await postSecurityApi("/auth/api/profile/otp/verify/", {
        challenge_id: emailNewChallengeId,
        purpose: "CHANGE_EMAIL_NEW",
        otp,
      });
      await postSecurityApi("/auth/api/profile/change-email/confirm/", {
        current_challenge_id: emailChallengeId,
        current_auth_token: emailCurrentAuthToken,
        new_challenge_id: emailNewChallengeId,
        new_auth_token: verifyData.auth_token,
        new_email: newEmailInput.trim(),
      });
      toast.success("Email updated successfully! Please log in again.");
      resetEmailFlow(false);
      window.location.href = `${SERVER_URL}/auth/login/`;
    } catch (err: any) {
      setEmailError(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  const handleResendNewEmailOtp = async () => {
    if (emailBusy) return;
    setEmailError("");
    setEmailBusy(true);
    try {
      const data = await postSecurityApi("/auth/api/profile/otp/resend/", {
        challenge_id: emailNewChallengeId,
        purpose: "CHANGE_EMAIL_NEW",
      });
      setEmailNewChallengeId(data.challenge_id);
      setEmailMasked(data.masked_email);
      setEmailExpiry(data.expires_in_seconds || 300);
      setEmailCooldown(data.cooldown_seconds || 60);
      toast.success("A new OTP has been sent to your new email address.");
    } catch (err: any) {
      setEmailError(err.message);
    } finally {
      setEmailBusy(false);
    }
  };

  // ── Change Password handlers ──
  const handlePwdVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdBusy) return;
    setPwdError("");
    setPwdBusy(true);
    try {
      const data = await postSecurityApi("/auth/api/profile/verify-password/", {
        flow: "CHANGE_PASSWORD",
        current_password: pwdCurrentPwd,
      });
      setPwdCurrentPwd("");
      setPwdChallengeId(data.challenge_id);
      setPwdMasked(data.masked_email);
      setPwdExpiry(data.expires_in_seconds || 300);
      setPwdCooldown(data.cooldown_seconds || 60);
      setPwdStep("otp");
    } catch (err: any) {
      setPwdError(err.message);
    } finally {
      setPwdBusy(false);
    }
  };

  const handleVerifyPwdOtp = async (otp: string) => {
    if (pwdBusy) return;
    setPwdError("");
    setPwdBusy(true);
    try {
      const data = await postSecurityApi("/auth/api/profile/otp/verify/", {
        challenge_id: pwdChallengeId,
        purpose: "CHANGE_PASSWORD",
        otp,
      });
      setPwdAuthToken(data.auth_token);
      setPwdStep("enter_new_password");
    } catch (err: any) {
      setPwdError(err.message);
    } finally {
      setPwdBusy(false);
    }
  };

  const handleResendPwdOtp = async () => {
    if (pwdBusy) return;
    setPwdError("");
    setPwdBusy(true);
    try {
      const data = await postSecurityApi("/auth/api/profile/otp/resend/", {
        challenge_id: pwdChallengeId,
        purpose: "CHANGE_PASSWORD",
      });
      setPwdChallengeId(data.challenge_id);
      setPwdMasked(data.masked_email);
      setPwdExpiry(data.expires_in_seconds || 300);
      setPwdCooldown(data.cooldown_seconds || 60);
      toast.success("A new OTP has been sent to your registered email.");
    } catch (err: any) {
      setPwdError(err.message);
    } finally {
      setPwdBusy(false);
    }
  };

  const handleConfirmPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdBusy) return;
    setPwdError("");
    if (newPassword.length < 15) {
      setPwdError("Password must be at least 15 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError("Passwords do not match.");
      return;
    }
    setPwdBusy(true);
    try {
      await postSecurityApi("/auth/api/profile/change-password/confirm/", {
        challenge_id: pwdChallengeId,
        auth_token: pwdAuthToken,
        new_password: newPassword,
        confirm_password: confirmPassword,
      });
      toast.success("Password changed successfully! Please log in again.");
      resetPasswordFlow(false);
      window.location.href = `${SERVER_URL}/auth/login/`;
    } catch (err: any) {
      setPwdError(err.message);
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <div
      style={{
        backgroundColor: "#f0f4f8",
        padding: "24px 20px",
        minHeight: "calc(100vh - 140px)",
        boxSizing: "border-box",
        fontFamily: "'Inter', 'Segoe UI', sans-serif",
        width: "100%",
      }}
    >
      <div
        style={{
          maxWidth: "880px",
          margin: "0 auto",
          display: "flex",
          flexDirection: "column",
          gap: "20px",
          width: "100%",
          boxSizing: "border-box",
        }}
      >
        <h1
          style={{
            margin: 0,
            fontSize: "22px",
            fontWeight: 700,
            color: "#153f74",
            letterSpacing: "-0.01em",
          }}
        >
          My Profile
        </h1>

        {/* CARD 1 — PROFILE OVERVIEW */}
        <section
          aria-label="Profile Overview"
          style={{
            backgroundColor: "#ffffff",
            borderRadius: "16px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 2px 10px rgba(15, 23, 42, 0.04)",
            padding: "24px",
            boxSizing: "border-box",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              width: "100%",
              minWidth: 0,
              boxSizing: "border-box",
            }}
          >
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "10px",
                  minWidth: 0,
                }}
              >
                <h2
                  style={{
                    margin: 0,
                    fontSize: "18px",
                    fontWeight: 700,
                    color: "#0f172a",
                    overflowWrap: "anywhere",
                  }}
                >
                  {displayName}
                </h2>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "3px 10px",
                    borderRadius: "9999px",
                    backgroundColor: "#eaf1f8",
                    color: "#153f74",
                    fontSize: "12px",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                >
                  <BadgeCheck size={14} strokeWidth={2} />
                  {displayRole}
                </span>
              </div>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: "10px",
                  fontSize: "14px",
                  color: "#475569",
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    minWidth: 0,
                  }}
                >
                  <Mail size={15} strokeWidth={1.8} style={{ flexShrink: 0 }} />
                  <span style={{ overflowWrap: "anywhere" }}>{displayEmail}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEmailError("");
                    setEmailStep("password");
                  }}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                    padding: "4px 10px",
                    borderRadius: "6px",
                    border: "1px solid #bfdbfe",
                    backgroundColor: "#eff6ff",
                    color: "#153f74",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  <Pencil size={12} />
                  Change Email
                </button>
              </div>
          </div>
        </section>

        {/* CARD 2 — ACCOUNT INFORMATION */}
        <section
          aria-label="Account Information"
          style={{
            backgroundColor: "#ffffff",
            borderRadius: "16px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 2px 10px rgba(15, 23, 42, 0.04)",
            padding: "24px",
            boxSizing: "border-box",
            width: "100%",
          }}
        >
          <h3
            style={{
              margin: "0 0 18px 0",
              fontSize: "15px",
              fontWeight: 700,
              color: "#153f74",
            }}
          >
            Account Information
          </h3>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
              gap: "20px",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            <div style={{ minWidth: 0, boxSizing: "border-box" }}>
              <label
                style={{
                  display: "block",
                  marginBottom: "6px",
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  color: "#475569",
                }}
              >
                Username
              </label>
              <div
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#f8fafc",
                  color: "#0f172a",
                  fontSize: "14px",
                  fontWeight: 500,
                  lineHeight: 1.45,
                  overflowWrap: "anywhere",
                  minWidth: 0,
                }}
              >
                {displayName}
              </div>
            </div>

            <div style={{ minWidth: 0, boxSizing: "border-box" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: "6px",
                }}
              >
                <label
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    color: "#475569",
                  }}
                >
                  Email Address
                </label>
              </div>
              <div
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#f8fafc",
                  color: "#0f172a",
                  fontSize: "14px",
                  fontWeight: 500,
                  lineHeight: 1.45,
                  overflowWrap: "anywhere",
                  minWidth: 0,
                }}
              >
                {displayEmail}
              </div>
            </div>

            <div style={{ minWidth: 0, boxSizing: "border-box" }}>
              <label
                style={{
                  display: "block",
                  marginBottom: "6px",
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  color: "#475569",
                }}
              >
                Role
              </label>
              <div
                aria-readonly="true"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#f8fafc",
                  color: "#0f172a",
                  fontSize: "14px",
                  fontWeight: 600,
                  lineHeight: 1.45,
                  overflowWrap: "anywhere",
                  minWidth: 0,
                }}
              >
                {displayRole}
              </div>
            </div>
          </div>
        </section>

        {/* CARD 3 — ACCOUNT SECURITY */}
        <section
          aria-label="Account Security"
          style={{
            backgroundColor: "#ffffff",
            borderRadius: "16px",
            border: "1px solid #e2e8f0",
            boxShadow: "0 2px 10px rgba(15, 23, 42, 0.04)",
            padding: "24px",
            boxSizing: "border-box",
            width: "100%",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "16px",
              width: "100%",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "14px",
                flex: "1 1 260px",
                minWidth: 0,
              }}
            >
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
                <Shield size={20} strokeWidth={1.8} />
              </div>
              <div style={{ minWidth: 0 }}>
                <h3
                  style={{
                    margin: "0 0 4px 0",
                    fontSize: "15px",
                    fontWeight: 700,
                    color: "#153f74",
                  }}
                >
                  Account Security
                </h3>
                <p
                  style={{
                    margin: 0,
                    fontSize: "13px",
                    color: "#64748b",
                    lineHeight: 1.45,
                  }}
                >
                  Protect your account with OTP-verified password updates.
                </p>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "10px",
                alignItems: "center",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setPwdError("");
                  setPwdStep("password");
                }}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  height: "40px",
                  padding: "0 16px",
                  borderRadius: "8px",
                  border: "none",
                  backgroundColor: "#153f74",
                  color: "#ffffff",
                  fontSize: "13px",
                  fontWeight: 600,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                <Lock size={15} strokeWidth={1.8} />
                Change Password
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Modal: Change Email Step 1 — Verify Current Password */}
      {emailStep === "password" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-email-pwd-heading"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1200,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <form
            onSubmit={handleEmailVerifyPassword}
            style={{
              width: "100%",
              maxWidth: "420px",
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              border: "1px solid #e2e8f0",
              boxShadow: "0 16px 40px rgba(15, 23, 42, 0.18)",
              padding: "24px",
              boxSizing: "border-box",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <h2 id="change-email-pwd-heading" style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#153f74" }}>
                Verify Your Identity
              </h2>
              <button type="button" onClick={() => resetEmailFlow()} style={{ background: "transparent", border: "none", cursor: "pointer", color: "#64748b" }} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: "0 0 14px 0", fontSize: "13px", color: "#475569" }}>
              Enter your current account password to receive a verification OTP on your registered email.
            </p>
            <label style={{ display: "block", marginBottom: "6px", fontSize: "12px", fontWeight: 600, color: "#334155" }}>
              Current Password
            </label>
            <div style={{ position: "relative", marginBottom: "14px" }}>
              <input
                type={showEmailCurPwd ? "text" : "password"}
                required
                autoComplete="current-password"
                value={emailCurrentPwd}
                onChange={(e) => setEmailCurrentPwd(e.target.value)}
                style={{
                  width: "100%",
                  height: "42px",
                  padding: "0 40px 0 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  boxSizing: "border-box",
                  fontSize: "14px",
                }}
              />
              <button
                type="button"
                onClick={() => setShowEmailCurPwd((p) => !p)}
                aria-label={showEmailCurPwd ? "Hide password" : "Show password"}
                style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", color: "#64748b", padding: 0, display: "flex" }}
              >
                {showEmailCurPwd ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {emailError && (
              <div role="alert" style={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: "8px", padding: "8px 12px", fontSize: "12.5px", marginBottom: "14px" }}>
                {emailError}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" onClick={() => resetEmailFlow()} style={{ height: "40px", padding: "0 14px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 600, fontSize: "13px", cursor: "pointer" }}>
                Cancel
              </button>
              <button type="submit" disabled={emailBusy || !emailCurrentPwd} style={{ height: "40px", padding: "0 16px", borderRadius: "8px", border: "none", background: emailBusy || !emailCurrentPwd ? "#94a3b8" : "#153f74", color: "#fff", fontWeight: 600, fontSize: "13px", cursor: emailBusy || !emailCurrentPwd ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {emailBusy && <Loader2 size={14} className="animate-spin" />}
                Continue
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Change Email Step 2 — Current Email OTP */}
      <OtpVerificationModal
        open={emailStep === "otp_current"}
        heading="Verify Current Email"
        subtitle="Enter the 6-digit OTP sent to your current registered email:"
        maskedEmail={emailMasked}
        expiresInSeconds={emailExpiry}
        cooldownSeconds={emailCooldown}
        submitting={emailBusy}
        resending={emailBusy}
        errorMessage={emailError}
        onVerify={handleVerifyCurrentEmailOtp}
        onResend={handleResendCurrentEmailOtp}
        onCancel={() => resetEmailFlow()}
      />

      {/* Modal: Change Email Step 3 — New Email Entry */}
      {emailStep === "enter_new_email" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-email-new-heading"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1200,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <form
            onSubmit={handleRequestNewEmailOtp}
            style={{
              width: "100%",
              maxWidth: "420px",
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              border: "1px solid #e2e8f0",
              boxShadow: "0 16px 40px rgba(15, 23, 42, 0.18)",
              padding: "24px",
              boxSizing: "border-box",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <h2 id="change-email-new-heading" style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#153f74" }}>
                Enter New Email Address
              </h2>
              <button type="button" onClick={() => resetEmailFlow()} style={{ background: "transparent", border: "none", cursor: "pointer", color: "#64748b" }} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: "0 0 12px 0", fontSize: "13px", color: "#475569" }}>
              {isStudent
                ? "Student accounts must use an institutional @tcetmumbai.in email address."
                : "Enter the new email address you want to associate with this account."}
            </p>
            <label style={{ display: "block", marginBottom: "6px", fontSize: "12px", fontWeight: 600, color: "#334155" }}>
              New Email Address
            </label>
            <input
              type="email"
              required
              value={newEmailInput}
              onChange={(e) => {
                setNewEmailInput(e.target.value);
                setEmailNewChallengeId("");
              }}
              placeholder={isStudent ? "name@tcetmumbai.in" : "name@example.com"}
              style={{
                width: "100%",
                height: "42px",
                padding: "0 12px",
                borderRadius: "8px",
                border: "1px solid #cbd5e1",
                boxSizing: "border-box",
                marginBottom: "14px",
                fontSize: "14px",
              }}
            />
            {emailError && (
              <div role="alert" style={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: "8px", padding: "8px 12px", fontSize: "12.5px", marginBottom: "14px" }}>
                {emailError}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" onClick={() => resetEmailFlow()} style={{ height: "40px", padding: "0 14px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 600, fontSize: "13px", cursor: "pointer" }}>
                Cancel
              </button>
              <button type="submit" disabled={emailBusy || !newEmailInput.trim()} style={{ height: "40px", padding: "0 16px", borderRadius: "8px", border: "none", background: emailBusy || !newEmailInput.trim() ? "#94a3b8" : "#153f74", color: "#fff", fontWeight: 600, fontSize: "13px", cursor: emailBusy || !newEmailInput.trim() ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {emailBusy && <Loader2 size={14} className="animate-spin" />}
                Send OTP
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Change Email Step 4 — New Email OTP */}
      <OtpVerificationModal
        open={emailStep === "otp_new"}
        heading="Verify New Email"
        subtitle="Enter the 6-digit OTP sent to your proposed new email:"
        maskedEmail={emailMasked}
        expiresInSeconds={emailExpiry}
        cooldownSeconds={emailCooldown}
        submitting={emailBusy}
        resending={emailBusy}
        errorMessage={emailError}
        onVerify={handleVerifyNewEmailOtpAndConfirm}
        onResend={handleResendNewEmailOtp}
        onBack={() => {
          setEmailError("");
          setEmailStep("enter_new_email");
        }}
        onCancel={() => resetEmailFlow()}
      />

      {/* Modal: Change Password Step 1 — Verify Current Password */}
      {pwdStep === "password" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-pwd-current-heading"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1200,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <form
            onSubmit={handlePwdVerifyPassword}
            style={{
              width: "100%",
              maxWidth: "420px",
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              border: "1px solid #e2e8f0",
              boxShadow: "0 16px 40px rgba(15, 23, 42, 0.18)",
              padding: "24px",
              boxSizing: "border-box",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <h2 id="change-pwd-current-heading" style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#153f74" }}>
                Verify Current Password
              </h2>
              <button type="button" onClick={() => resetPasswordFlow()} style={{ background: "transparent", border: "none", cursor: "pointer", color: "#64748b" }} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: "0 0 14px 0", fontSize: "13px", color: "#475569" }}>
              Enter your current password to receive a 6-digit security OTP on your registered email.
            </p>
            <label style={{ display: "block", marginBottom: "6px", fontSize: "12px", fontWeight: 600, color: "#334155" }}>
              Current Password
            </label>
            <div style={{ position: "relative", marginBottom: "14px" }}>
              <input
                type={showPwdCur ? "text" : "password"}
                required
                autoComplete="current-password"
                value={pwdCurrentPwd}
                onChange={(e) => setPwdCurrentPwd(e.target.value)}
                style={{
                  width: "100%",
                  height: "42px",
                  padding: "0 40px 0 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  boxSizing: "border-box",
                  fontSize: "14px",
                }}
              />
              <button
                type="button"
                onClick={() => setShowPwdCur((p) => !p)}
                aria-label={showPwdCur ? "Hide password" : "Show password"}
                style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", color: "#64748b", padding: 0, display: "flex" }}
              >
                {showPwdCur ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {pwdError && (
              <div role="alert" style={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: "8px", padding: "8px 12px", fontSize: "12.5px", marginBottom: "14px" }}>
                {pwdError}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" onClick={() => resetPasswordFlow()} style={{ height: "40px", padding: "0 14px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 600, fontSize: "13px", cursor: "pointer" }}>
                Cancel
              </button>
              <button type="submit" disabled={pwdBusy || !pwdCurrentPwd} style={{ height: "40px", padding: "0 16px", borderRadius: "8px", border: "none", background: pwdBusy || !pwdCurrentPwd ? "#94a3b8" : "#153f74", color: "#fff", fontWeight: 600, fontSize: "13px", cursor: pwdBusy || !pwdCurrentPwd ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {pwdBusy && <Loader2 size={14} className="animate-spin" />}
                Continue
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Change Password Step 2 — OTP */}
      <OtpVerificationModal
        open={pwdStep === "otp"}
        heading="Verify Password Change"
        subtitle="Enter the 6-digit OTP sent to your registered email:"
        maskedEmail={pwdMasked}
        expiresInSeconds={pwdExpiry}
        cooldownSeconds={pwdCooldown}
        submitting={pwdBusy}
        resending={pwdBusy}
        errorMessage={pwdError}
        onVerify={handleVerifyPwdOtp}
        onResend={handleResendPwdOtp}
        onCancel={() => resetPasswordFlow()}
      />

      {/* Modal: Change Password Step 3 — New Password */}
      {pwdStep === "enter_new_password" && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="change-pwd-new-heading"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1200,
            backgroundColor: "rgba(15, 23, 42, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <form
            onSubmit={handleConfirmPasswordChange}
            style={{
              width: "100%",
              maxWidth: "420px",
              backgroundColor: "#ffffff",
              borderRadius: "16px",
              border: "1px solid #e2e8f0",
              boxShadow: "0 16px 40px rgba(15, 23, 42, 0.18)",
              padding: "24px",
              boxSizing: "border-box",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <h2 id="change-pwd-new-heading" style={{ margin: 0, fontSize: "17px", fontWeight: 700, color: "#153f74" }}>
                Set New Password
              </h2>
              <button type="button" onClick={() => resetPasswordFlow()} style={{ background: "transparent", border: "none", cursor: "pointer", color: "#64748b" }} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: "0 0 12px 0", fontSize: "12.5px", color: "#475569", lineHeight: 1.45 }}>
              Use a strong password or passphrase of at least 15 characters. Avoid common passwords or reusing your current password.
            </p>
            <label style={{ display: "block", marginBottom: "6px", fontSize: "12px", fontWeight: 600, color: "#334155" }}>
              New Password
            </label>
            <div style={{ position: "relative", marginBottom: "10px" }}>
              <input
                type={showPwdNew ? "text" : "password"}
                required
                minLength={15}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                style={{
                  width: "100%",
                  height: "42px",
                  padding: "0 40px 0 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  boxSizing: "border-box",
                  fontSize: "14px",
                }}
              />
              <button
                type="button"
                onClick={() => setShowPwdNew((p) => !p)}
                aria-label={showPwdNew ? "Hide password" : "Show password"}
                style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", color: "#64748b", padding: 0, display: "flex" }}
              >
                {showPwdNew ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {newPassword.length > 0 && (
              <div style={{ marginBottom: "12px" }}>
                <div style={{ display: "flex", gap: "4px", marginBottom: "4px" }}>
                  {[1, 2, 3, 4].map((lvl) => (
                    <div
                      key={lvl}
                      style={{
                        flex: 1,
                        height: "4px",
                        borderRadius: "2px",
                        backgroundColor:
                          pwdStrengthScore >= lvl
                            ? pwdStrengthScore === 4 && pwdLengthOk
                              ? "#16a34a"
                              : pwdStrengthScore >= 3
                              ? "#ca8a04"
                              : "#dc2626"
                            : "#e2e8f0",
                      }}
                    />
                  ))}
                </div>
                <span style={{ fontSize: "11.5px", color: pwdLengthOk && pwdStrengthScore === 4 ? "#15803d" : "#475569" }}>
                  {!pwdLengthOk
                    ? `${15 - newPassword.length} more character(s) required (min 15)`
                    : pwdStrengthScore === 4
                    ? "Strong passphrase"
                    : "Include uppercase, lowercase, and numbers/symbols"}
                </span>
              </div>
            )}
            <label style={{ display: "block", marginBottom: "6px", fontSize: "12px", fontWeight: 600, color: "#334155" }}>
              Confirm New Password
            </label>
            <div style={{ position: "relative", marginBottom: "14px" }}>
              <input
                type={showPwdConfirm ? "text" : "password"}
                required
                minLength={15}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={{
                  width: "100%",
                  height: "42px",
                  padding: "0 40px 0 12px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  boxSizing: "border-box",
                  fontSize: "14px",
                }}
              />
              <button
                type="button"
                onClick={() => setShowPwdConfirm((p) => !p)}
                aria-label={showPwdConfirm ? "Hide password" : "Show password"}
                style={{ position: "absolute", right: "10px", top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", color: "#64748b", padding: 0, display: "flex" }}
              >
                {showPwdConfirm ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {pwdError && (
              <div role="alert" style={{ backgroundColor: "#fef2f2", border: "1px solid #fecaca", color: "#b91c1c", borderRadius: "8px", padding: "8px 12px", fontSize: "12.5px", marginBottom: "14px" }}>
                {pwdError}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
              <button type="button" onClick={() => resetPasswordFlow()} style={{ height: "40px", padding: "0 14px", borderRadius: "8px", border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 600, fontSize: "13px", cursor: "pointer" }}>
                Cancel
              </button>
              <button type="submit" disabled={pwdBusy || !newPassword || !confirmPassword} style={{ height: "40px", padding: "0 16px", borderRadius: "8px", border: "none", background: pwdBusy || !newPassword || !confirmPassword ? "#94a3b8" : "#153f74", color: "#fff", fontWeight: 600, fontSize: "13px", cursor: pwdBusy || !newPassword || !confirmPassword ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {pwdBusy && <Loader2 size={14} className="animate-spin" />}
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default MyProfile;
