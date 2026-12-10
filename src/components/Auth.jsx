import { useEffect, useState } from "react";

import {
  applyActionCode,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  onAuthStateChanged,
  signOut,
} from "firebase/auth";

import { doc, setDoc, getDoc } from "firebase/firestore";

import { auth } from "./firebase.js";
import { db } from "./firestore.js";

import DonorForm from "./DonorForm.jsx";
import NGO from "./NGO.jsx";
import Volunteer from "./Volunteer.jsx";
import Profile from "./Profile.jsx";
import ImpactDashboard from "./ImpactDashboard.jsx";
import RouteMap from "./RouteMap.jsx";
import NotificationBell from "./NotificationBell.jsx";
import { API_BASE, setActiveUser, syncUserProfileToBackend } from "./donationStore.js";

import "./Auth.css";
import "./Dashboard.css";

const LOCAL_PROFILES_KEY = "replate-user-profiles";
const LOCAL_EMAIL_MAP_KEY = "replate-email-profiles";
const ACTIVE_SESSION_KEY = "replate-active-session";

let firestoreUnavailable = false;

const checkBackendEmailVerified = async (userEmail) => {
  const clean = (userEmail || "").trim().toLowerCase();
  if (!clean) return false;
  try {
    const res = await fetch(
      `${API_BASE}/api/auth/verification-status?email=${encodeURIComponent(clean)}`
    );
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data?.verified);
  } catch {
    return false;
  }
};

const sendBrandedVerification = async (
  firebaseUser,
  { emailAddress, displayName, selectedRole }
) => {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";

  try {
    const res = await fetch(`${API_BASE}/api/auth/send-verification`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: emailAddress,
        name: displayName,
        role: selectedRole,
        origin,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.emailSent) {
        return { mode: "custom_smtp" };
      }
    }
  } catch {
    // Fall back to Firebase email verification link if backend/SMTP is unavailable
  }

  const continueUrl = `${origin}/?verified=1&role=${encodeURIComponent(
    selectedRole
  )}&verifiedEmail=${encodeURIComponent(emailAddress)}`;
  try {
    await sendEmailVerification(firebaseUser, {
      url: continueUrl,
      handleCodeInApp: false,
    });
  } catch (err) {
    if (
      err?.code === "auth/unauthorized-continue-uri" ||
      err?.code === "auth/invalid-continue-uri"
    ) {
      await sendEmailVerification(firebaseUser);
    } else {
      throw err;
    }
  }
  return { mode: "firebase" };
};

// Normalize old role names
const normalizeRole = (role) => {
  if (!role) return "";

  const normalized = role.trim().toLowerCase();

  if (normalized === "donor") return "Donor";
  if (normalized === "receiver" || normalized === "ngo") return "NGO";
  if (normalized === "volunteer") return "Volunteer";

  return "";
};

async function fetchBackendUserProfile(uid, email) {
  try {
    const res = await fetch(`${API_BASE}/api/users`);
    if (!res.ok) return null;
    const data = await res.json();
    const users = Array.isArray(data?.users) ? data.users : [];
    const emailLower = (email || "").trim().toLowerCase();
    return (
      users.find((u) => uid && u.uid === uid) ||
      users.find((u) => emailLower && (u.email || "").trim().toLowerCase() === emailLower) ||
      null
    );
  } catch {
    return null;
  }
}

function formatFirebaseAuthError(error, hindi) {
  const code = error?.code || "";
  if (code === "auth/email-already-in-use") {
    return hindi
      ? "यह ईमेल पहले से पंजीकृत है। कृपया लॉगिन करें।"
      : "This email is already registered. Please sign in instead.";
  }
  if (code === "auth/invalid-email") {
    return hindi ? "कृपया मान्य ईमेल पता दर्ज करें।" : "Please enter a valid email address.";
  }
  if (code === "auth/weak-password") {
    return hindi
      ? "पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।"
      : "Password must be at least 6 characters long.";
  }
  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found"
  ) {
    return hindi
      ? "ईमेल या पासवर्ड गलत है।"
      : "Invalid email or password. Please check your credentials.";
  }
  if (code === "auth/too-many-requests") {
    return hindi
      ? "बहुत अधिक प्रयास हुए। कृपया कुछ समय बाद पुनः प्रयास करें।"
      : "Too many attempts. Please wait a moment and try again.";
  }
  if (code === "auth/network-request-failed") {
    return hindi
      ? "नेटवर्क त्रुटि। कृपया अपना इंटरनेट कनेक्शन जाँचें।"
      : "Network error. Please check your internet connection.";
  }
  return error?.message || (hindi ? "प्रमाणीकरण विफल रहा।" : "Authentication failed.");
}

function readStorageMap(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    return {};
  }
}

function saveLocalProfile(profileData) {
  if (!profileData) return;
  try {
    const uidMap = readStorageMap(LOCAL_PROFILES_KEY);
    if (profileData.uid) {
      uidMap[profileData.uid] = profileData;
      localStorage.setItem(LOCAL_PROFILES_KEY, JSON.stringify(uidMap));
    }

    if (profileData.email) {
      const emailMap = readStorageMap(LOCAL_EMAIL_MAP_KEY);
      emailMap[profileData.email.trim().toLowerCase()] = profileData;
      localStorage.setItem(LOCAL_EMAIL_MAP_KEY, JSON.stringify(emailMap));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function getLocalProfile(uid, email) {
  const uidMap = readStorageMap(LOCAL_PROFILES_KEY);
  if (uid && uidMap[uid]) return uidMap[uid];

  if (email) {
    const emailMap = readStorageMap(LOCAL_EMAIL_MAP_KEY);
    const key = email.trim().toLowerCase();
    if (emailMap[key]) return emailMap[key];
  }
  return null;
}

function readActiveSession() {
  try {
    return JSON.parse(localStorage.getItem(ACTIVE_SESSION_KEY)) || null;
  } catch {
    return null;
  }
}

function saveActiveSession(session) {
  try {
    if (session) {
      localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
    } else {
      localStorage.removeItem(ACTIVE_SESSION_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

const ROLE_CARDS = [
  {
    id: "Donor",
    icon: "🍱",
    titleEn: "Donor",
    titleHi: "डोनर",
    descEn: "Mess, caterer or host",
    descHi: "मेस, कैटरर या आयोजक",
  },
  {
    id: "NGO",
    icon: "🏛️",
    titleEn: "NGO",
    titleHi: "एनजीओ",
    descEn: "Receive & serve meals",
    descHi: "भोजन प्राप्त व वितरण",
  },
  {
    id: "Volunteer",
    icon: "🚴",
    titleEn: "Volunteer",
    titleHi: "स्वयंसेवक",
    descEn: "Pickup & OTP handover",
    descHi: "पिकअप व OTP डिलीवरी",
  },
];

function Auth({ language = "en", onBackHome }) {
  const hindi = language === "hi";
  const t = (en, hi) => (hindi ? hi : en);

  const [page, setPage] = useState("login");
  const [role, setRole] = useState("Donor");

  // Common fields
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Donor fields
  const [donorOrgName, setDonorOrgName] = useState("");
  const [donorType, setDonorType] = useState("College Mess / Hostel");
  const [pickupAddress, setPickupAddress] = useState("");

  // NGO fields
  const [ngoName, setNgoName] = useState("");
  const [ngoRegId, setNgoRegId] = useState("");
  const [ngoCapacity, setNgoCapacity] = useState("");
  const [ngoDietary, setNgoDietary] = useState("Vegetarian Only");
  const [ngoAddress, setNgoAddress] = useState("");

  // Volunteer fields
  const [volunteerZone, setVolunteerZone] = useState("");
  const [volunteerVehicle, setVolunteerVehicle] = useState("Two-Wheeler");
  const [volunteerAvailability, setVolunteerAvailability] = useState("Flexible / Anytime");

  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [needsVerification, setNeedsVerification] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [user, setUser] = useState(null);
  const [userRole, setUserRole] = useState("");
  const [profile, setProfile] = useState(null);
  const [view, setView] = useState("dashboard");
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(false);
  const [verifyBanner, setVerifyBanner] = useState(null);

  useEffect(() => {
    if (!showWelcomeSplash) return;
    const timer = setTimeout(() => {
      setShowWelcomeSplash(false);
    }, 3400);
    return () => clearTimeout(timer);
  }, [showWelcomeSplash]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get("verifyToken");
    const mode = params.get("mode");
    const oobCode = params.get("oobCode");
    const verifiedFlag = params.get("verified");
    const queryRole = normalizeRole(params.get("role"));
    const queryEmail = (params.get("verifiedEmail") || "").trim();

    if (!verifyToken && verifiedFlag !== "1" && !(mode === "verifyEmail" && oobCode)) {
      return;
    }

    const cleanUrl = () => {
      window.history.replaceState({}, document.title, window.location.pathname);
    };

    if (verifyToken) {
      let active = true;
      setVerifyBanner({
        status: "loading",
        title: t("Verifying your email...", "आपका ईमेल सत्यापित हो रहा है..."),
        text: t("Confirming your RE:PLATE verification link.", "RE:PLATE सत्यापन लिंक की पुष्टि हो रही है।"),
      });

      fetch(`${API_BASE}/api/auth/verify-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: verifyToken }),
      })
        .then((res) => (res.ok ? res.json() : { ok: false, reason: "invalid" }))
        .then((data) => {
          if (!active) return;
          cleanUrl();
          if (data?.ok) {
            const matchedRole = normalizeRole(data.role) || queryRole || "Donor";
            setRole(matchedRole);
            if (data.email) setEmail(data.email);
            setPage("login");
            setVerifyBanner({
              status: "success",
              title: t("🎉 Email Verification Successful!", "🎉 ईमेल सत्यापन सफल हो गया!"),
              text: t(
                `Your ${matchedRole} account (${data.email}) on RE:PLATE is verified! Please sign in below to open your dashboard.`,
                `RE:PLATE पर आपका ${matchedRole} खाता (${data.email}) सत्यापित हो गया है! अब नीचे लॉगिन करें।`
              ),
            });
          } else {
            setVerifyBanner({
              status: "error",
              title: t("⚠️ Verification Link Expired or Invalid", "⚠️ सत्यापन लिंक अमान्य या समाप्त हो गया"),
              text: t(
                "Please sign in below and click 'Resend Verification Email' to get a fresh RE:PLATE verification link.",
                "कृपया नीचे लॉगिन करें और नया RE:PLATE सत्यापन लिंक पाने के लिए 'सत्यापन ईमेल पुनः भेजें' पर क्लिक करें।"
              ),
            });
          }
        })
        .catch(() => {
          if (!active) return;
          setVerifyBanner({
            status: "error",
            title: t("⚠️ Could Not Verify Link", "⚠️ लिंक सत्यापित नहीं हो सका"),
            text: t(
              "Please make sure the backend server is reachable and try again.",
              "कृपया सर्वर से कनेक्शन जांचें और पुनः प्रयास करें।"
            ),
          });
        });

      return () => {
        active = false;
      };
    }

    if (mode === "verifyEmail" && oobCode) {
      let active = true;
      setVerifyBanner({
        status: "loading",
        title: t("Verifying your email...", "आपका ईमेल सत्यापित हो रहा है..."),
        text: t("Completing Firebase verification for RE:PLATE.", "RE:PLATE के लिए ईमेल सत्यापन पूरा हो रहा है।"),
      });
      applyActionCode(auth, oobCode)
        .then(() => {
          if (!active) return;
          cleanUrl();
          if (queryRole) setRole(queryRole);
          if (queryEmail) setEmail(queryEmail);
          setPage("login");
          setVerifyBanner({
            status: "success",
            title: t("🎉 Email Verification Successful!", "🎉 ईमेल सत्यापन सफल हो गया!"),
            text: t(
              "Your RE:PLATE email verification is complete! You can now sign in below.",
              "आपका RE:PLATE ईमेल सत्यापन पूरा हो गया है! अब आप नीचे लॉगिन कर सकते हैं।"
            ),
          });
        })
        .catch(() => {
          if (!active) return;
          cleanUrl();
          setVerifyBanner({
            status: "error",
            title: t("⚠️ Verification Link Expired or Already Used", "⚠️ सत्यापन लिंक पहले ही उपयोग हो चुका है या समाप्त हो गया"),
            text: t(
              "If you already verified earlier, sign in directly below or click Resend Verification Email.",
              "यदि आपने पहले ही सत्यापित कर लिया है, तो सीधे लॉगिन करें या पुनः भेजें पर क्लिक करें।"
            ),
          });
        });
      return () => {
        active = false;
      };
    }

    if (verifiedFlag === "1") {
      cleanUrl();
      if (queryRole) setRole(queryRole);
      if (queryEmail) setEmail(queryEmail);
      setPage("login");
      setVerifyBanner({
        status: "success",
        title: t("🎉 Email Verification Successful!", "🎉 ईमेल सत्यापन सफल हो गया!"),
        text: t(
          `Your ${queryRole || "RE:PLATE"} account${queryEmail ? ` (${queryEmail})` : ""} is now verified! Sign in below to continue.`,
          `आपका ${queryRole || "RE:PLATE"} खाता${queryEmail ? ` (${queryEmail})` : ""} सत्यापित हो गया है! आगे बढ़ने के लिए नीचे लॉगिन करें।`
        ),
      });
    }
  }, []);

  const showFeedback = (text, errorFlag = false, resendFlag = false) => {
    setMessage(text);
    setIsError(errorFlag);
    setNeedsVerification(resendFlag);
  };

  const resetSignupFields = () => {
    setName("");
    setPhone("");
    setCity("");
    setPassword("");
    setConfirmPassword("");
    setDonorOrgName("");
    setDonorType("College Mess / Hostel");
    setPickupAddress("");
    setNgoName("");
    setNgoRegId("");
    setNgoCapacity("");
    setNgoDietary("Vegetarian Only");
    setNgoAddress("");
    setVolunteerZone("");
    setVolunteerVehicle("Two-Wheeler");
    setVolunteerAvailability("Flexible / Anytime");
  };

  const buildRoleDetails = (selectedRole) => {
    if (selectedRole === "Donor") {
      return {
        organizationName: donorOrgName.trim() || name.trim() || "RE:PLATE Donor Partner",
        donorCategory: donorType,
        pickupAddress: pickupAddress.trim() || city.trim() || "Campus / Event Kitchen",
      };
    }

    if (selectedRole === "NGO") {
      return {
        ngoName: ngoName.trim() || name.trim() || "RE:PLATE NGO Partner",
        registrationId: ngoRegId.trim() || "PENDING-VERIFICATION",
        dailyCapacity: Number(ngoCapacity) > 0 ? Number(ngoCapacity) : 100,
        dietaryPreference: ngoDietary,
        ngoAddress: ngoAddress.trim() || city.trim() || "Distribution Center",
      };
    }

    return {
      serviceZone: volunteerZone.trim() || city.trim() || "City Rescue Zone",
      vehicleType: volunteerVehicle,
      availability: volunteerAvailability,
    };
  };

  const openDashboardWithProfile = (userObj, profileData, showWelcome = false) => {
    const correctedRole = normalizeRole(profileData?.role);
    if (!correctedRole) return false;

    const cleanProfile = {
      ...profileData,
      role: correctedRole,
    };

    saveLocalProfile(cleanProfile);
    saveActiveSession({ user: userObj, profile: cleanProfile });
    setActiveUser(cleanProfile);
    syncUserProfileToBackend(cleanProfile);
    setProfile(cleanProfile);
    setUserRole(correctedRole);
    setUser(userObj);
    setView("dashboard");
    setShowWelcomeSplash(Boolean(showWelcome));
    showFeedback("", false);
    return true;
  };

  const withFirestoreTimeout = (promise, ms = 1200) =>
    Promise.race([
      promise,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("firestore-timeout")), ms)
      ),
    ]);

  const tryFirestoreRead = async (uid) => {
    if (firestoreUnavailable) return null;
    try {
      const snapshot = await withFirestoreTimeout(getDoc(doc(db, "users", uid)));
      if (snapshot.exists()) {
        return snapshot.data();
      }
    } catch {
      firestoreUnavailable = true;
    }
    return null;
  };

  const tryFirestoreWrite = async (uid, data) => {
    if (firestoreUnavailable) return;
    try {
      await withFirestoreTimeout(setDoc(doc(db, "users", uid), data, { merge: true }));
    } catch {
      firestoreUnavailable = true;
    }
  };

  // RESTORE VERIFIED FIREBASE SESSION ON MOUNT
  useEffect(() => {
    let active = true;

    const savedSession = readActiveSession();
    const isMockSession =
      !savedSession?.user?.uid ||
      savedSession.user.uid.startsWith("local-") ||
      savedSession.user.uid.startsWith("session-") ||
      !savedSession.user.emailVerified;

    if (isMockSession && savedSession) {
      saveActiveSession(null);
    }

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;

      const isVerified = currentUser
        ? currentUser.emailVerified || (await checkBackendEmailVerified(currentUser.email))
        : false;
      if (!active) return;

      if (!currentUser || !isVerified) {
        saveActiveSession(null);
        setActiveUser(null);
        setUser(null);
        setUserRole("");
        setProfile(null);
        setCheckingAuth(false);
        return;
      }

      const firestoreData = await tryFirestoreRead(currentUser.uid);
      if (!active) return;

      const localData = getLocalProfile(currentUser.uid, currentUser.email);
      const backendData = (!firestoreData && !localData)
        ? await fetchBackendUserProfile(currentUser.uid, currentUser.email)
        : null;
      if (!active) return;

      const userData = firestoreData || localData || backendData;

      if (userData && normalizeRole(userData.role)) {
        openDashboardWithProfile(
          {
            uid: currentUser.uid,
            email: currentUser.email,
            displayName: currentUser.displayName,
            emailVerified: isVerified,
          },
          {
            ...userData,
            uid: currentUser.uid,
            email: currentUser.email,
          }
        );
      }

      setCheckingAuth(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // SIGNUP WITH STRICT VALIDATION + FIREBASE EMAIL VERIFICATION
  const handleSignup = async (e) => {
    e.preventDefault();
    showFeedback("", false);

    const selectedRole = normalizeRole(role);
    const trimmedEmail = email.trim();
    const phoneDigits = phone.replace(/\D/g, "");

    if (name.trim().length < 2) {
      showFeedback(
        t("Please enter your full name (at least 2 characters).", "कृपया अपना पूरा नाम दर्ज करें।"),
        true
      );
      return;
    }

    if (!phoneDigits || phoneDigits.length < 10 || phoneDigits.length > 15) {
      showFeedback(
        t("Please enter a valid 10-digit mobile number.", "कृपया मान्य 10 अंकों का मोबाइल नंबर दर्ज करें।"),
        true
      );
      return;
    }

    if (selectedRole === "Donor" && !pickupAddress.trim()) {
      showFeedback(
        t("Please enter your default pickup address.", "कृपया अपना डिफ़ॉल्ट पिकअप पता दर्ज करें।"),
        true
      );
      return;
    }

    if (selectedRole === "NGO" && (!ngoName.trim() || !ngoAddress.trim())) {
      showFeedback(
        t("Please enter both NGO Name and NGO Center Address.", "कृपया एनजीओ का नाम और पूरा पता दर्ज करें।"),
        true
      );
      return;
    }

    if (selectedRole === "Volunteer" && !volunteerZone.trim()) {
      showFeedback(
        t("Please enter your preferred pickup area / zone.", "कृपया अपना पसंदीदा पिकअप क्षेत्र दर्ज करें।"),
        true
      );
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      showFeedback(t("Please enter a valid email address.", "कृपया अपना मान्य ईमेल दर्ज करें।"), true);
      return;
    }

    if (password.length < 6) {
      showFeedback(
        t("Password must contain at least 6 characters.", "पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।"),
        true
      );
      return;
    }

    if (password !== confirmPassword) {
      showFeedback(t("Passwords do not match.", "पासवर्ड मेल नहीं खा रहे हैं।"), true);
      return;
    }

    const displayName =
      name.trim() ||
      donorOrgName.trim() ||
      ngoName.trim() ||
      trimmedEmail.split("@")[0];

    const roleDetails = buildRoleDetails(selectedRole);

    try {
      setLoading(true);
      const result = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
      const profileDoc = {
        uid: result.user.uid,
        name: displayName,
        email: result.user.email || trimmedEmail,
        phone: phone.trim(),
        city: city.trim(),
        role: selectedRole,
        roleDetails,
        createdAt: new Date().toISOString(),
      };

      await sendBrandedVerification(result.user, {
        emailAddress: trimmedEmail,
        displayName,
        selectedRole,
      });
      await tryFirestoreWrite(result.user.uid, profileDoc);
      saveLocalProfile(profileDoc);
      await syncUserProfileToBackend(profileDoc);
      await signOut(auth);
      saveActiveSession(null);

      resetSignupFields();
      setConfirmPassword("");
      setPage("login");
      showFeedback(
        t(
          `Account created! Verification link sent to ${trimmedEmail}. Please verify your email (check Inbox/Spam) before signing in.`,
          `खाता बन गया! ${trimmedEmail} पर सत्यापन लिंक भेजा गया है। लॉगिन करने से पहले कृपया अपना ईमेल सत्यापित करें।`
        ),
        false
      );
    } catch (error) {
      showFeedback(formatFirebaseAuthError(error, hindi), true);
    } finally {
      setLoading(false);
    }
  };

  // STRICT LOGIN WITH FIREBASE AUTH, EMAIL VERIFICATION & ROLE CHECK
  const handleLogin = async (e) => {
    e.preventDefault();
    showFeedback("", false);

    const selectedRole = normalizeRole(role);
    const trimmedEmail = email.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) || !password) {
      showFeedback(
        t("Please enter a valid email and password.", "कृपया मान्य ईमेल और पासवर्ड दर्ज करें।"),
        true
      );
      return;
    }

    try {
      setLoading(true);
      const result = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      const isVerified =
        result.user.emailVerified || (await checkBackendEmailVerified(trimmedEmail));

      if (!isVerified) {
        await signOut(auth);
        showFeedback(
          t(
            "Your email is not verified yet. Please open the RE:PLATE verification link in your email inbox (or Spam), then sign in again.",
            "आपका ईमेल अभी सत्यापित नहीं है। कृपया ईमेल इनबॉक्स/स्पैम में आए RE:PLATE सत्यापन लिंक से सत्यापित करें और फिर लॉगिन करें।"
          ),
          true,
          true
        );
        return;
      }

      const firestoreData = await tryFirestoreRead(result.user.uid);
      const localData = getLocalProfile(result.user.uid, result.user.email);
      const backendData = (!firestoreData && !localData)
        ? await fetchBackendUserProfile(result.user.uid, result.user.email)
        : null;
      const existingData = firestoreData || localData || backendData;

      const registeredRole = normalizeRole(existingData?.role);
      if (registeredRole && registeredRole !== selectedRole) {
        await signOut(auth);
        showFeedback(
          t(
            `This email is registered as ${registeredRole}. Please select the ${registeredRole} role card above to sign in.`,
            `यह ईमेल ${registeredRole} के रूप में पंजीकृत है। कृपया ऊपर ${registeredRole} कार्ड चुनकर लॉगिन करें।`
          ),
          true
        );
        return;
      }

      const userObj = {
        uid: result.user.uid,
        email: result.user.email,
        displayName: result.user.displayName,
        emailVerified: isVerified,
      };

      const finalProfile = {
        ...(existingData || {}),
        uid: userObj.uid,
        name: existingData?.name || userObj.displayName || trimmedEmail.split("@")[0],
        email: trimmedEmail,
        role: registeredRole || selectedRole,
        roleDetails: existingData?.roleDetails || buildRoleDetails(selectedRole),
        createdAt: existingData?.createdAt || new Date().toISOString(),
      };

      await tryFirestoreWrite(userObj.uid, finalProfile);
      openDashboardWithProfile(userObj, finalProfile, true);
    } catch (error) {
      showFeedback(formatFirebaseAuthError(error, hindi), true);
    } finally {
      setLoading(false);
    }
  };

  // RESEND VERIFICATION EMAIL
  const handleResendVerification = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      showFeedback(
        t("Enter your email and password above, then click Resend.", "ऊपर अपना ईमेल व पासवर्ड दर्ज करके पुनः भेजें पर क्लिक करें।"),
        true
      );
      return;
    }

    try {
      setLoading(true);
      const selectedRole = normalizeRole(role) || "Donor";
      const result = await signInWithEmailAndPassword(auth, trimmedEmail, password);
      const isVerified =
        result.user.emailVerified || (await checkBackendEmailVerified(trimmedEmail));
      if (isVerified) {
        showFeedback(
          t("Email is already verified! Click Sign In below.", "ईमेल पहले से सत्यापित है! अब नीचे लॉगिन पर क्लिक करें।"),
          false
        );
      } else {
        await sendBrandedVerification(result.user, {
          emailAddress: trimmedEmail,
          displayName: result.user.displayName || trimmedEmail.split("@")[0],
          selectedRole,
        });
        showFeedback(
          t(
            `New RE:PLATE verification email (${selectedRole}) sent to ${trimmedEmail}. Please check Inbox/Spam.`,
            `${trimmedEmail} पर नया RE:PLATE (${selectedRole}) सत्यापन ईमेल भेज दिया गया है। कृपया इनबॉक्स/स्पैम जाँचें।`
          ),
          false
        );
      }
      await signOut(auth);
    } catch (error) {
      showFeedback(formatFirebaseAuthError(error, hindi), true);
    } finally {
      setLoading(false);
    }
  };

  // FORGOT PASSWORD
  const handleReset = async () => {
    showFeedback("", false);

    if (!email.trim()) {
      showFeedback(t("Please enter your email address first.", "कृपया पहले अपना ईमेल दर्ज करें।"), true);
      return;
    }

    try {
      setLoading(true);
      await sendPasswordResetEmail(auth, email.trim());
      showFeedback(
        t("Password reset link sent to your email.", "पासवर्ड रीसेट लिंक आपके ईमेल पर भेज दिया गया है।"),
        false
      );
    } catch (error) {
      showFeedback(error.message, true);
    } finally {
      setLoading(false);
    }
  };

  // LOGOUT -> AUTOMATICALLY RETURNS TO HOME PAGE
  const handleLogout = async () => {
    try {
      saveActiveSession(null);
      setActiveUser(null);
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch {
      // Ignore signOut errors during fallback session cleanup
    } finally {
      setShowWelcomeSplash(false);
      setUser(null);
      setUserRole("");
      setProfile(null);
      setView("dashboard");
      setPassword("");
      setConfirmPassword("");
      if (onBackHome) {
        onBackHome();
      }
    }
  };

  // WAIT FOR AUTH TO BE CHECKED
  if (checkingAuth) {
    return (
      <div className="auth-checking">
        <div className="auth-checking-card">
          <span className="auth-checking-icon">🌿</span>
          <p>{t("Loading RE:PLATE account...", "RE:PLATE खाता लोड हो रहा है...")}</p>
        </div>
      </div>
    );
  }

  // ROLE-BASED DASHBOARD (FULL-SCREEN WELCOME MESSAGE BEFORE DASHBOARD ON LOGIN)
  if (user && userRole) {
    const headerTitle =
      profile?.roleDetails?.ngoName ||
      profile?.roleDetails?.organizationName ||
      profile?.name ||
      user.displayName ||
      user.email;

    if (showWelcomeSplash) {
      const welcomeConfig = {
        Donor: {
          icon: "🍱",
          badge: t("Donor Portal · Food Hero", "डोनर पोर्टल · अन्नदाता"),
          headline: t(`Welcome back, ${headerTitle}!`, `दिल से स्वागत है, ${headerTitle}!`),
          quote: t(
            "Thank you for turning extra meals into hope today. Every plate you share brings warmth, dignity, and a smile to someone's table.",
            "आज अतिरिक्त भोजन को उम्मीद में बदलने के लिए धन्यवाद। आपकी बाँटी हुई हर थाली किसी के चेहरे पर मुस्कान और सम्मान लाती है।"
          ),
        },
        NGO: {
          icon: "🏛️",
          badge: t("NGO Partner · Community Bridge", "एनजीओ पार्टनर · सेवा सेतु"),
          headline: t(`Welcome back, ${headerTitle}!`, `दिल से स्वागत है, ${headerTitle}!`),
          quote: t(
            "Thank you for being the caring bridge between surplus food and hungry hearts. Together, we make sure no good meal ever goes to waste.",
            "जरूरतमंदों तक समय पर भोजन पहुँचाने का प्यारा सेतु बनने के लिए धन्यवाद। आपके सहयोग से कोई भी अच्छा भोजन व्यर्थ नहीं जाता।"
          ),
        },
        Volunteer: {
          icon: "🚴",
          badge: t("Rescue Volunteer · On-Time Hero", "स्वयंसेवक · समय के नायक"),
          headline: t(`Welcome back, ${headerTitle}!`, `दिल से स्वागत है, ${headerTitle}!`),
          quote: t(
            "Thank you for stepping up on the road today! Every pickup and delivery you complete brings fresh food safely to someone who truly needs it.",
            "आज सेवा के लिए कदम बढ़ाने का दिल से धन्यवाद! आपका हर पिकअप और डिलीवरी किसी जरूरतमंद तक सुरक्षित भोजन पहुँचाता है।"
          ),
        },
      }[userRole] || {
        icon: "🌿",
        badge: "RE:PLATE",
        headline: t(`Welcome, ${headerTitle}!`, `स्वागत है, ${headerTitle}!`),
        quote: t(
          "Together we rescue food and spread kindness.",
          "आइए मिलकर भोजन बचाएँ और खुशियाँ फैलाएँ।"
        ),
      };

      return (
        <div className={`auth-welcome-screen is-${userRole.toLowerCase()}`}>
          <div className="auth-welcome-card">
            <div className="auth-welcome-icon">{welcomeConfig.icon}</div>
            <span className="auth-welcome-badge">🌿 {welcomeConfig.badge}</span>
            <h1>{welcomeConfig.headline}</h1>
            <p className="auth-welcome-quote">{welcomeConfig.quote}</p>

            <div className="auth-welcome-progress" aria-hidden="true">
              <div className="auth-welcome-progress-bar" />
            </div>

            <button
              type="button"
              className="auth-welcome-enter-btn"
              onClick={() => setShowWelcomeSplash(false)}
            >
              {t(`Open ${userRole} Dashboard →`, `${userRole} डैशबोर्ड खोलें →`)}
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="auth-dashboard">
        <nav className="dash-nav">
          <span className="dash-brand">🌿 RE:PLATE · {userRole}</span>

          <div className="dash-nav-actions">
            <button
              type="button"
              className={view === "dashboard" ? "active" : ""}
              onClick={() => setView("dashboard")}
            >
              {t("Dashboard", "डैशबोर्ड")}
            </button>

            {userRole === "Volunteer" && (
              <button
                type="button"
                className={view === "route-map" ? "active" : ""}
                onClick={() => setView("route-map")}
              >
                🗺️ {t("Route Map", "रूट मैप")}
              </button>
            )}

            {userRole !== "Volunteer" && (
              <button
                type="button"
                className={view === "impact" ? "active" : ""}
                onClick={() => setView("impact")}
              >
                📊 {t("Impact", "प्रभाव")}
              </button>
            )}

            <button
              type="button"
              className={view === "profile" ? "active" : ""}
              onClick={() => setView("profile")}
            >
              👤 {t("My Profile", "प्रोफ़ाइल")}
            </button>

            <NotificationBell
              role={userRole}
              language={language}
            />

            <button
              type="button"
              className="dash-logout-btn"
              onClick={handleLogout}
            >
              {t("Logout", "लॉगआउट")}
            </button>
          </div>
        </nav>

        {view === "dashboard" && (
          <div className="dash-view">
            <header className="dash-header">
              <div className="dash-greeting">
                <span className="dash-role-pill">
                  {userRole === "Donor" && `🍱 ${t("Donor Portal", "डोनर पोर्टल")}`}
                  {userRole === "NGO" && `🏛️ ${t("NGO Partner Portal", "एनजीओ पार्टनर पोर्टल")}`}
                  {userRole === "Volunteer" && `🚴 ${t("Volunteer Rescue Portal", "स्वयंसेवक पोर्टल")}`}
                </span>
                <h1>{t("Welcome to RE:PLATE!", "RE:PLATE में आपका स्वागत है!")}</h1>
                <h2>
                  {t("Hello,", "नमस्ते,")} {headerTitle}
                </h2>
                <p>
                  {userRole === "Donor" &&
                    t(
                      "List surplus food with AI quantity preview, safety countdown, and OTP-verified handovers.",
                      "अतिरिक्त भोजन साझा करें और सुरक्षित समय व OTP के साथ डिलीवरी ट्रैक करें।"
                    )}
                  {userRole === "NGO" &&
                    t(
                      "Review urgency-ranked donations nearby, manage capacity, and verify deliveries with OTP.",
                      "आस-पास उपलब्ध भोजन की प्राथमिकता देखें, क्षमता प्रबंधित करें और डिलीवरी सत्यापित करें।"
                    )}
                  {userRole === "Volunteer" &&
                    t(
                      "Accept nearby food rescues, follow priority routes, and complete OTP + photo handovers.",
                      "नजदीकी पिकअप स्वीकार करें, मार्ग देखें और OTP व फोटो के साथ डिलीवरी पूरी करें।"
                    )}
                </p>
              </div>
            </header>

            {userRole === "Donor" && <DonorForm language={language} profile={profile} />}
            {userRole === "NGO" && <NGO language={language} profile={profile} />}
            {userRole === "Volunteer" && <Volunteer language={language} profile={profile} />}
          </div>
        )}

        {userRole === "Volunteer" && view === "route-map" && (
          <div className="dash-view">
            <RouteMap language={language} profile={profile} />
          </div>
        )}

        {userRole !== "Volunteer" && view === "impact" && (
          <div className="dash-view">
            <ImpactDashboard language={language} profile={profile} />
          </div>
        )}

        {view === "profile" && (
          <Profile
            user={user}
            profile={profile}
            role={userRole}
            language={language}
            onLogout={handleLogout}
            onProfileUpdate={async (updatedFields) => {
              if (!profile) return null;
              const correctedRole = normalizeRole(profile?.role || userRole);
              const nextProfile = {
                ...profile,
                role: correctedRole,
                name: profile.name,
                email: profile.email,
                createdAt: profile.createdAt,
                phone: updatedFields?.phone !== undefined ? String(updatedFields.phone).trim() : profile.phone || "",
                ...(correctedRole === "Volunteer"
                  ? {
                      city: updatedFields?.city !== undefined ? String(updatedFields.city).trim() : profile.city || "",
                      roleDetails: {
                        ...(profile.roleDetails || {}),
                        ...(updatedFields?.roleDetails || {}),
                      },
                    }
                  : {}),
              };
              saveLocalProfile(nextProfile);
              saveActiveSession({ user, profile: nextProfile });
              setActiveUser(nextProfile);
              setProfile(nextProfile);
              await Promise.allSettled([
                syncUserProfileToBackend(nextProfile),
                user?.uid ? tryFirestoreWrite(user.uid, nextProfile) : Promise.resolve(),
              ]);
              return nextProfile;
            }}
          />
        )}
      </div>
    );
  }

  // FULL-SCREEN LOGIN AND SIGNUP SCREEN
  return (
    <div className="auth-page">
      {/* LEFT BRAND & IMPACT PANEL */}
      <aside className="auth-left">
        <div className="auth-left-inner">
          <div className="auth-brand-pill">
            <span>🌿</span>
            <strong>RE:PLATE</strong>
            <span className="auth-pill-tag">{t("Smart Food Rescue", "स्मार्ट फूड रेस्क्यू")}</span>
          </div>

          <h2>
            {t(
              "Turn surplus meals into timely hope.",
              "अतिरिक्त भोजन को समय पर उम्मीद में बदलें।"
            )}
          </h2>

          <p className="auth-left-lead">
            {t(
              "Every plate of surplus food reaches a hungry person before it stops being safe to eat.",
              "अतिरिक्त भोजन की हर थाली सुरक्षित समय समाप्त होने से पहले जरूरतमंद व्यक्ति तक पहुँचे।"
            )}
          </p>

          <div className="auth-benefits">
            <div className="auth-benefit-card">
              <span className="auth-benefit-icon">📸</span>
              <div>
                <h3>{t("AI Food Scan & Safety Timer", "AI फूड स्कैन व सेफ्टी टाइमर")}</h3>
                <p>
                  {t(
                    "Estimate portions fast and prioritize food by safe pickup window.",
                    "मात्रा का अनुमान लगाएँ और सुरक्षित समय के अनुसार प्राथमिकता तय करें।"
                  )}
                </p>
              </div>
            </div>

            <div className="auth-benefit-card">
              <span className="auth-benefit-icon">🏛️</span>
              <div>
                <h3>{t("Verified NGO Matching", "सत्यापित एनजीओ मिलान")}</h3>
                <p>
                  {t(
                    "Match donations by distance, capacity, and dietary preference.",
                    "दूरी, क्षमता और आहार प्राथमिकता के आधार पर सही एनजीओ जोड़ें।"
                  )}
                </p>
              </div>
            </div>

            <div className="auth-benefit-card">
              <span className="auth-benefit-icon">🔐</span>
              <div>
                <h3>{t("OTP & Photo Handover Proof", "OTP व फोटो हैंडओवर प्रमाण")}</h3>
                <p>
                  {t(
                    "Volunteers confirm every pickup and delivery securely.",
                    "स्वयंसेवक हर पिकअप और डिलीवरी को सुरक्षित रूप से सत्यापित करते हैं।"
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="auth-left-footer">
            <span>♻️ 1,000+ {t("Meals Pilot Goal", "भोजन पायलट लक्ष्य")}</span>
            <span>•</span>
            <span>⏱️ &lt; 60 min {t("Rescue Target", "पिकअप लक्ष्य")}</span>
          </div>
        </div>
      </aside>

      {/* RIGHT FORM PANEL */}
      <main className="auth-right">
        {onBackHome && (
          <div className="auth-right-topbar">
            <button
              type="button"
              className="auth-back-home-btn"
              onClick={onBackHome}
            >
              {t("← Back to Home", "← होम पर वापस जाएँ")}
            </button>
          </div>
        )}

        <div className={`auth-card ${page === "signup" ? "is-signup" : ""}`}>
          {verifyBanner && (
            <div className={`auth-verify-banner is-${verifyBanner.status}`} role="status">
              <div className="auth-verify-banner-copy">
                <strong>{verifyBanner.title}</strong>
                <p>{verifyBanner.text}</p>
              </div>
              <button
                type="button"
                className="auth-verify-close"
                aria-label="Close notice"
                onClick={() => setVerifyBanner(null)}
              >
                ✕
              </button>
            </div>
          )}

          <div className="auth-mode-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={page === "login"}
              className={page === "login" ? "active" : ""}
              onClick={() => {
                setPage("login");
                showFeedback("", false);
              }}
            >
              {t("Sign In", "लॉगिन")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={page === "signup"}
              className={page === "signup" ? "active" : ""}
              onClick={() => {
                setPage("signup");
                showFeedback("", false);
              }}
            >
              {t("Create Account", "नया खाता बनाएँ")}
            </button>
          </div>

          <div className="auth-card-header">
            <h1>
              {page === "login"
                ? t(`Sign In as ${role}`, `${role} के रूप में लॉगिन करें`)
                : t(`Join as ${role}`, `${role} के रूप में जुड़ें`)}
            </h1>
            <p>
              {page === "login"
                ? t(
                    "Select Donor, NGO, or Volunteer and enter your email and password.",
                    "डोनर, एनजीओ या स्वयंसेवक चुनें और अपना ईमेल व पासवर्ड दर्ज करें।"
                  )
                : t(
                    "Select your role and enter your details to open your dashboard.",
                    "अपनी भूमिका चुनें और डैशबोर्ड खोलने के लिए विवरण भरें।"
                  )}
            </p>
          </div>

          {/* 3 ROLE CARDS SHOWN IN BOTH LOGIN AND SIGN UP */}
          <div className="role-cards">
            {ROLE_CARDS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={role === item.id ? "role-card active" : "role-card"}
                onClick={() => {
                  setRole(item.id);
                  showFeedback("", false);
                }}
              >
                <span className="role-card-icon">{item.icon}</span>
                <strong>{hindi ? item.titleHi : item.titleEn}</strong>
                <small>{hindi ? item.descHi : item.descEn}</small>
              </button>
            ))}
          </div>

          <form className="auth-form" onSubmit={page === "login" ? handleLogin : handleSignup}>
            {page === "signup" && (
              <>
                <div className="auth-field-grid">
                  <div className="auth-field">
                    <label htmlFor="auth-name">
                      {role === "NGO"
                        ? t("Coordinator Full Name", "समन्वयक का पूरा नाम")
                        : t("Full Name", "पूरा नाम")}{" "}
                      <span>*</span>
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      placeholder={t("e.g. Aarav Sharma", "जैसे: आरव शर्मा")}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </div>

                  <div className="auth-field">
                    <label htmlFor="auth-phone">
                      {t("Phone Number", "फ़ोन नंबर")} <span>*</span>
                    </label>
                    <input
                      id="auth-phone"
                      type="tel"
                      placeholder={t("10-digit mobile number", "10 अंकों का मोबाइल नंबर")}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {/* DONOR SPECIFIC FIELDS */}
                {role === "Donor" && (
                  <div className="auth-role-section">
                    <div className="auth-role-section-title">
                      🍱 {t("Donor Details", "डोनर विवरण")}
                    </div>

                    <div className="auth-field">
                      <label htmlFor="donor-type">
                        {t("Donor Category", "डोनर श्रेणी")}
                      </label>
                      <select
                        id="donor-type"
                        value={donorType}
                        onChange={(e) => setDonorType(e.target.value)}
                      >
                        <option value="College Mess / Hostel">{t("College Mess / Hostel", "कॉलेज मेस / हॉस्टल")}</option>
                        <option value="Restaurant / Cafe">{t("Restaurant / Cafe", "रेस्टोरेंट / कैफ़े")}</option>
                        <option value="Event / Wedding Caterer">{t("Event / Wedding Caterer", "इवेंट / वेडिंग कैटरर")}</option>
                        <option value="Individual / Home">{t("Individual / Home", "व्यक्तिगत / घर")}</option>
                      </select>
                    </div>

                    <div className="auth-field">
                      <label htmlFor="donor-org">
                        {t("Organization / Mess / Venue Name", "संस्था / मेस / स्थान का नाम")}
                      </label>
                      <input
                        id="donor-org"
                        type="text"
                        placeholder={t("e.g. Hostel Mess A / Royal Caterers", "जैसे: हॉस्टल मेस A")}
                        value={donorOrgName}
                        onChange={(e) => setDonorOrgName(e.target.value)}
                      />
                    </div>

                    <div className="auth-field">
                      <label htmlFor="donor-address">
                        {t("Default Pickup Address", "डिफ़ॉल्ट पिकअप पता")} <span>*</span>
                      </label>
                      <input
                        id="donor-address"
                        type="text"
                        placeholder={t("Building, street, landmark", "भवन, गली, लैंडमार्क")}
                        value={pickupAddress}
                        onChange={(e) => setPickupAddress(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                )}

                {/* NGO SPECIFIC FIELDS */}
                {role === "NGO" && (
                  <div className="auth-role-section">
                    <div className="auth-role-section-title">
                      🏛️ {t("NGO Details", "एनजीओ विवरण")}
                    </div>

                    <div className="auth-field-grid">
                      <div className="auth-field">
                        <label htmlFor="ngo-name">
                          {t("NGO / Trust Name", "एनजीओ / ट्रस्ट का नाम")} <span>*</span>
                        </label>
                        <input
                          id="ngo-name"
                          type="text"
                          placeholder={t("e.g. Annapurna Seva Trust", "जैसे: अन्नपूर्णा सेवा ट्रस्ट")}
                          value={ngoName}
                          onChange={(e) => setNgoName(e.target.value)}
                          required
                        />
                      </div>

                      <div className="auth-field">
                        <label htmlFor="ngo-reg">
                          {t("Registration / Darpan ID", "पंजीकरण / दर्पण आईडी")}
                        </label>
                        <input
                          id="ngo-reg"
                          type="text"
                          placeholder={t("e.g. DL/2023/0123456", "जैसे: DL/2023/0123456")}
                          value={ngoRegId}
                          onChange={(e) => setNgoRegId(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="auth-field-grid">
                      <div className="auth-field">
                        <label htmlFor="ngo-capacity">
                          {t("Daily Capacity (meals)", "दैनिक क्षमता (थालियाँ)")}
                        </label>
                        <input
                          id="ngo-capacity"
                          type="number"
                          min="1"
                          placeholder={t("e.g. 150", "जैसे: 150")}
                          value={ngoCapacity}
                          onChange={(e) => setNgoCapacity(e.target.value)}
                        />
                      </div>

                      <div className="auth-field">
                        <label htmlFor="ngo-dietary">
                          {t("Dietary Preference", "आहार प्राथमिकता")}
                        </label>
                        <select
                          id="ngo-dietary"
                          value={ngoDietary}
                          onChange={(e) => setNgoDietary(e.target.value)}
                        >
                          <option value="Vegetarian Only">{t("Vegetarian Only", "केवल शाकाहारी")}</option>
                          <option value="Both Veg & Non-Veg">{t("Both Veg & Non-Veg", "शाकाहारी और मांसाहारी दोनों")}</option>
                          <option value="Jain + Vegetarian">{t("Jain + Vegetarian", "जैन + शाकाहारी")}</option>
                        </select>
                      </div>
                    </div>

                    <div className="auth-field">
                      <label htmlFor="ngo-address">
                        {t("NGO Center Address", "एनजीओ केंद्र का पता")} <span>*</span>
                      </label>
                      <input
                        id="ngo-address"
                        type="text"
                        placeholder={t("Full distribution center address", "केंद्र का पूरा पता")}
                        value={ngoAddress}
                        onChange={(e) => setNgoAddress(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                )}

                {/* VOLUNTEER SPECIFIC FIELDS */}
                {role === "Volunteer" && (
                  <div className="auth-role-section">
                    <div className="auth-role-section-title">
                      🚴 {t("Volunteer Details", "स्वयंसेवक विवरण")}
                    </div>

                    <div className="auth-field">
                      <label htmlFor="vol-zone">
                        {t("Preferred Pickup Area / Zone", "पसंदीदा पिकअप क्षेत्र")} <span>*</span>
                      </label>
                      <input
                        id="vol-zone"
                        type="text"
                        placeholder={t("e.g. North Campus, Sector 18", "जैसे: नॉर्थ कैंपस, सेक्टर 18")}
                        value={volunteerZone}
                        onChange={(e) => setVolunteerZone(e.target.value)}
                        required
                      />
                    </div>

                    <div className="auth-field-grid">
                      <div className="auth-field">
                        <label htmlFor="vol-vehicle">
                          {t("Vehicle Type", "वाहन का प्रकार")}
                        </label>
                        <select
                          id="vol-vehicle"
                          value={volunteerVehicle}
                          onChange={(e) => setVolunteerVehicle(e.target.value)}
                        >
                          <option value="Two-Wheeler">{t("Two-Wheeler", "दोपहिया वाहन")}</option>
                          <option value="Car / Van">{t("Car / Van", "कार / वैन")}</option>
                          <option value="Bicycle / On Foot">{t("Bicycle / On Foot", "साइकिल / पैदल")}</option>
                        </select>
                      </div>

                      <div className="auth-field">
                        <label htmlFor="vol-availability">
                          {t("Availability", "उपलब्धता")}
                        </label>
                        <select
                          id="vol-availability"
                          value={volunteerAvailability}
                          onChange={(e) => setVolunteerAvailability(e.target.value)}
                        >
                          <option value="Flexible / Anytime">{t("Flexible / Anytime", "किसी भी समय")}</option>
                          <option value="Weekdays">{t("Weekdays", "सप्ताह के दिन")}</option>
                          <option value="Weekends & Evenings">{t("Weekends & Evenings", "वीकेंड व शाम")}</option>
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                <div className="auth-field">
                  <label htmlFor="auth-city">
                    {t("City / Locality", "शहर / क्षेत्र")}
                  </label>
                  <input
                    id="auth-city"
                    type="text"
                    placeholder={t("e.g. Mumbai", "जैसे: मुंबई")}
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                </div>
              </>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email">
                {t("Email Address", "ईमेल पता")} <span>*</span>
              </label>
              <input
                id="auth-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className={page === "signup" ? "auth-field-grid" : ""}>
              <div className="auth-field">
                <label htmlFor="auth-password">
                  {t("Password", "पासवर्ड")} <span>*</span>
                </label>
                <div className="auth-password-wrap">
                  <input
                    id="auth-password"
                    type={showPassword ? "text" : "password"}
                    placeholder={t("Enter password", "पासवर्ड दर्ज करें")}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="auth-toggle-pw"
                    onClick={() => setShowPassword((prev) => !prev)}
                  >
                    {showPassword ? t("Hide", "छिपाएँ") : t("Show", "देखें")}
                  </button>
                </div>
              </div>

              {page === "signup" && (
                <div className="auth-field">
                  <label htmlFor="auth-confirm-password">
                    {t("Confirm Password", "पासवर्ड की पुष्टि करें")} <span>*</span>
                  </label>
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? "text" : "password"}
                    placeholder={t("Re-enter password", "दोबारा पासवर्ड दर्ज करें")}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </div>
              )}
            </div>

            {page === "login" && (
              <div className="auth-login-helpers">
                <button
                  type="button"
                  className="forgot"
                  onClick={handleReset}
                  disabled={loading}
                >
                  {t("Forgot Password?", "पासवर्ड भूल गए?")}
                </button>
              </div>
            )}

            <button
              type="submit"
              className="auth-submit"
              disabled={loading}
            >
              {loading
                ? t("Please wait...", "कृपया प्रतीक्षा करें...")
                : page === "login"
                  ? t(`Sign In as ${role} →`, `${role} डैशबोर्ड खोलें →`)
                  : t(`Create ${role} Account →`, `${role} खाता बनाएँ →`)}
            </button>
          </form>

          {message && (
            <div
              className={`auth-message ${isError ? "is-error" : "is-success"}`}
              role={isError ? "alert" : "status"}
            >
              <p>{message}</p>
              {needsVerification && page === "login" && (
                <button
                  type="button"
                  className="auth-resend-btn"
                  onClick={handleResendVerification}
                  disabled={loading}
                >
                  📧 {t("Resend Verification Email", "सत्यापन ईमेल पुनः भेजें")}
                </button>
              )}
            </div>
          )}

          <p className="auth-switch">
            {page === "login"
              ? t("Don't have an account?", "क्या आपका खाता नहीं है?")
              : t("Already have an account?", "क्या पहले से खाता है?")}

            <button
              type="button"
              onClick={() => {
                setPage(page === "login" ? "signup" : "login");
                showFeedback("", false);
              }}
            >
              {page === "login" ? t("Create Account", "साइन अप करें") : t("Sign In", "लॉगिन करें")}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}

export default Auth;
