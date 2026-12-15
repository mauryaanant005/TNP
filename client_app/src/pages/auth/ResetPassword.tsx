import React, { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { Lock, Key, CheckCircle2, AlertCircle, Eye, EyeOff, Check, X } from "lucide-react";
import { api } from "@/lib/api";
import { SERVER_URL } from "@/constant";
import toast from "react-hot-toast";
import { AuthLayout } from "@/components/AuthLayout";

const ResetPassword = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const resetToken = location.state?.reset_token || "";
  const email = location.state?.email || "";

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    if (!resetToken) {
      navigate("/forgot-password");
    }
  }, [resetToken, navigate]);

  const hasMinLength = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSpecial = /[^A-Za-z0-9]/.test(password);

  const requirementList = [
    { label: "At least 8 characters", met: hasMinLength },
    { label: "1 Uppercase letter (A-Z)", met: hasUpper },
    { label: "1 Lowercase letter (a-z)", met: hasLower },
    { label: "1 Number (0-9)", met: hasNumber },
  ];

  const missingRequirements = requirementList
    .filter((req) => !req.met)
    .map((req) => req.label);

  const meetsAllRequirements = missingRequirements.length === 0;
  const passwordsMatch = Boolean(confirmPassword) && password === confirmPassword;

  const strengthScore = [hasMinLength, hasUpper, hasLower, hasNumber, hasSpecial].filter(Boolean).length;
  const strengthProgress = (strengthScore / 5) * 100;

  const getStrengthColor = () => {
    if (strengthScore <= 2) return { bar: "#ef4444", text: "#dc2626" };
    if (strengthScore <= 4) return { bar: "#f59e0b", text: "#d97706" };
    return { bar: "#10b981", text: "#059669" };
  };

  const getStrengthLabel = () => {
    if (strengthScore <= 2) return "Weak";
    if (strengthScore <= 4) return "Medium";
    return "Strong";
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);

    if (!password) {
      const msg = "Please enter a new password according to the requirements below.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    if (!meetsAllRequirements) {
      const msg = `Set password according to requirements. Missing: ${missingRequirements.join(", ")}.`;
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    if (!confirmPassword || password !== confirmPassword) {
      const msg = "Passwords do not match. Please enter the same password in both fields.";
      setErrorMsg(msg);
      toast.error(msg);
      return;
    }

    setErrorMsg(null);
    setLoading(true);

    try {
      await api.post(
        "/auth/api/password_reset/confirm/",
        {
          reset_token: resetToken,
          new_password: password,
          confirm_password: confirmPassword,
        },
        {
          withCredentials: true,
        }
      );

      setSuccess(true);
      toast.success("Password reset successfully! Redirecting to login...");

      setTimeout(() => {
        window.location.href = `${SERVER_URL}/auth/login/`;
      }, 2500);
    } catch (err: any) {
      const msg =
        err.response?.data?.error || "Failed to reset password. Please try again.";
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <AuthLayout
        leftTitle="Password Updated!"
        leftSubtitle="Your password has been changed successfully. You can now sign in with your new credentials."
        badgeText="Account Secured"
        cardTitle="Password Updated"
        cardSubtitle="Your account credentials have been securely updated."
      >
        <div className="text-center py-4 space-y-4">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 shadow-inner">
            <CheckCircle2 className="h-10 w-10" />
          </div>

          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Your password has been updated. You will be redirected to the login portal shortly.
          </p>

          <button
            type="button"
            onClick={() => {
              window.location.href = `${SERVER_URL}/auth/login/`;
            }}
            className="w-full mt-2 rounded-xl bg-[#153f74] py-3 text-sm font-bold text-white shadow-md shadow-[#153f74]/20 transition hover:bg-[#0f2e55] cursor-pointer"
            style={{
              backgroundColor: "#153f74",
              color: "#ffffff",
              border: "none",
              outline: "none",
            }}
          >
            Go to Login Now
          </button>
        </div>
      </AuthLayout>
    );
  }

  const strengthColors = getStrengthColor();

  return (
    <AuthLayout
      leftTitle="Almost Done!"
      leftSubtitle="Create a strong, secure new password for your TCET portal account."
      badgeText="Secure Password Setup"
      cardTitle="Reset Password"
      cardSubtitle={email ? `Account: ${email}` : "Set your new account password"}
    >
      {errorMsg && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleReset} noValidate className="space-y-4">
        {/* New Password Input */}
        <div>
          <label
            htmlFor="new-password-input"
            className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5"
          >
            New Password
          </label>
          <div className="relative flex items-center">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-500">
              <Lock className="h-4 w-4" />
            </div>
            <input
              id="new-password-input"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Enter new password"
              disabled={loading}
              className="w-full rounded-xl py-2.5 pl-10 pr-11 text-sm font-medium placeholder-slate-400 transition focus:outline-none focus:ring-2 focus:ring-[#153f74]/20"
              style={{
                backgroundColor: "#f8fafc",
                color: "#0f172a",
                borderWidth: "1px",
                borderStyle: "solid",
                borderColor: attemptedSubmit && !meetsAllRequirements ? "#f43f5e" : "#cbd5e1",
                boxSizing: "border-box",
              }}
            />
            <button
              type="button"
              aria-label={showPassword ? "Hide new password" : "Show new password"}
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-0 flex items-center justify-center text-slate-500 hover:text-[#153f74] cursor-pointer"
              style={{
                backgroundColor: "transparent",
                border: "none",
                outline: "none",
                boxShadow: "none",
                padding: "0 12px",
                margin: 0,
              }}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Password Strength Meter */}
        {password && (
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs font-bold text-slate-700">
              <span>Password Strength</span>
              <span style={{ color: strengthColors.text }}>
                {getStrengthLabel()}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${strengthProgress}%`,
                  backgroundColor: strengthColors.bar,
                }}
              />
            </div>
          </div>
        )}

        {/* Confirm Password Input */}
        <div>
          <label
            htmlFor="confirm-password-input"
            className="block text-xs font-bold text-slate-800 uppercase tracking-wider mb-1.5"
          >
            Confirm Password
          </label>
          <div className="relative flex items-center">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-500">
              <Key className="h-4 w-4" />
            </div>
            <input
              id="confirm-password-input"
              type={showConfirmPassword ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Confirm new password"
              disabled={loading}
              className="w-full rounded-xl py-2.5 pl-10 pr-11 text-sm font-medium placeholder-slate-400 transition focus:outline-none focus:ring-2 focus:ring-[#153f74]/20"
              style={{
                backgroundColor: "#f8fafc",
                color: "#0f172a",
                borderWidth: "1px",
                borderStyle: "solid",
                borderColor:
                  (confirmPassword && confirmPassword !== password) ||
                  (attemptedSubmit && !passwordsMatch)
                    ? "#f43f5e"
                    : "#cbd5e1",
                boxSizing: "border-box",
              }}
            />
            <button
              type="button"
              aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
              onClick={() => setShowConfirmPassword(!showConfirmPassword)}
              className="absolute inset-y-0 right-0 flex items-center justify-center text-slate-500 hover:text-[#153f74] cursor-pointer"
              style={{
                backgroundColor: "transparent",
                border: "none",
                outline: "none",
                boxShadow: "none",
                padding: "0 12px",
                margin: 0,
              }}
            >
              {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {confirmPassword && confirmPassword !== password && (
            <p className="mt-1.5 text-xs text-rose-600 font-semibold">
              Passwords do not match.
            </p>
          )}
          {confirmPassword && confirmPassword === password && meetsAllRequirements && (
            <p className="mt-1.5 text-xs text-emerald-600 font-semibold">
              Passwords match.
            </p>
          )}
        </div>

        {/* Requirements Checklist */}
        <div
          className="rounded-xl p-3.5"
          style={{
            backgroundColor: "#f8fafc",
            borderWidth: "1px",
            borderStyle: "solid",
            borderColor: attemptedSubmit && !meetsAllRequirements ? "#fecdd3" : "#e2e8f0",
          }}
        >
          <p className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
            Password Requirements
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
            {requirementList.map((req) => {
              const showMissingError = attemptedSubmit && !req.met;
              return (
                <span
                  key={req.label}
                  className="flex items-center gap-1.5"
                  style={{
                    color: req.met
                      ? "#047857"
                      : showMissingError
                      ? "#e11d48"
                      : "#475569",
                    fontWeight: req.met || showMissingError ? 600 : 500,
                  }}
                >
                  {req.met ? (
                    <Check className="h-3.5 w-3.5 shrink-0" style={{ color: "#059669" }} />
                  ) : showMissingError ? (
                    <X className="h-3.5 w-3.5 shrink-0" style={{ color: "#e11d48" }} />
                  ) : (
                    <span className="inline-block h-1.5 w-1.5 rounded-full bg-slate-400 mx-1 shrink-0" />
                  )}
                  {req.label}
                </span>
              );
            })}
          </div>
        </div>

        <button
          id="reset-confirm-btn"
          type="submit"
          disabled={loading}
          className="w-full mt-2 flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white shadow-md transition hover:opacity-95 active:scale-[0.99] disabled:opacity-60 cursor-pointer"
          style={{
            backgroundColor: "#153f74",
            color: "#ffffff",
            border: "none",
            outline: "none",
          }}
        >
          {loading ? (
            <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : (
            <Lock className="h-4 w-4" />
          )}
          <span>{loading ? "Resetting Password..." : "Reset Password"}</span>
        </button>
      </form>
    </AuthLayout>
  );
};

export default ResetPassword;
