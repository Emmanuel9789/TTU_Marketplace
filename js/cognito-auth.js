import { apiDeleteProtected } from "./api.js";
export const REGION = "us-east-1";
export const CLIENT_ID = "46t2doea9l0or8mbi8abo7r52n";
const COGNITO_URL = `https://cognito-idp.${REGION}.amazonaws.com/`;

const KEYS = {
  idToken: "ttuCognitoIdToken",
  accessToken: "ttuCognitoAccessToken",
  refreshToken: "ttuCognitoRefreshToken",
  expiresAt: "ttuCognitoExpiresAt",
  email: "ttuMarketplaceEmail"
};

async function cognitoRequest(target, parameters) {
  const response = await fetch(COGNITO_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": `AWSCognitoIdentityProviderService.${target}`
    },
    body: JSON.stringify(parameters)
  });

  let result = {};
  try { result = await response.json(); } catch (_) {}

  if (!response.ok) {
    const code = String(result.__type || result.code || "").split("#").pop();
    const messages = {
      NotAuthorizedException: "Incorrect email or password.",
      UserNotFoundException: "No account found. Please sign up first.",
      UserNotConfirmedException: "Your account is not confirmed. Please verify your email.",
      PasswordResetRequiredException: "Your password must be reset before signing in.",
      TooManyRequestsException: "Too many attempts. Please wait and try again.",
      LimitExceededException: "Too many requests. Please try again later."
    };
    const error = new Error(messages[code] || result.message || "Authentication request failed.");
    error.code = code;
    throw error;
  }
  return result;
}

function saveSession(authenticationResult, email) {
  const now = Math.floor(Date.now() / 1000);
  if (email && email !== sessionStorage.getItem(KEYS.email)) {
    sessionStorage.removeItem("ttuMarketplaceProfile");
    sessionStorage.removeItem(KEYS.refreshToken);
  }
  sessionStorage.setItem(KEYS.idToken, authenticationResult.IdToken || "");
  sessionStorage.setItem(KEYS.accessToken, authenticationResult.AccessToken || "");
  if (authenticationResult.RefreshToken) {
    sessionStorage.setItem(KEYS.refreshToken, authenticationResult.RefreshToken);
  }
  sessionStorage.setItem(KEYS.expiresAt, String(now + Number(authenticationResult.ExpiresIn || 3600)));
  if (email) sessionStorage.setItem(KEYS.email, email);
}

export async function signInWithCognito(email, password, askCode) {
  let result = await cognitoRequest("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH", ClientId: CLIENT_ID,
    AuthParameters: { USERNAME: email, PASSWORD: password }
  });
  if (result.ChallengeName === "SOFTWARE_TOKEN_MFA" && askCode) {
    const code = await askCode();
    const response = await fetch("https://5zlby4eoak.execute-api.us-east-1.amazonaws.com/dev/admin/mfa-complete", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({username:result.ChallengeParameters?.USER_ID_FOR_SRP || email, session:result.Session, code})
    });
    result = await response.json();
    if (!response.ok) throw new Error(result.message || "Verification failed. Sign in again.");
  }
  if (!result.AuthenticationResult) throw new Error("Additional authentication is required. Contact support.");
  saveSession(result.AuthenticationResult, email);
  return result.AuthenticationResult;
}
export async function beginAuthenticator() {
  return cognitoRequest("AssociateSoftwareToken", {AccessToken: await requireCognitoSession()});
}
export async function finishAuthenticator(code) {
  const token = await requireCognitoSession();
  const result = await cognitoRequest("VerifySoftwareToken", {AccessToken:token, UserCode:code});
  if (result.Status !== "SUCCESS") throw new Error("Authenticator verification failed.");
  await cognitoRequest("SetUserMFAPreference", {AccessToken:token, SoftwareTokenMfaSettings:{Enabled:true,PreferredMfa:true}});
}
export async function authenticatorStatus() {
  const result = await cognitoRequest("GetUser", {AccessToken:await requireCognitoSession()});
  return (result.UserMFASettingList || []).includes("SOFTWARE_TOKEN_MFA");
}

let refreshInFlight;
async function refreshSessionIfNeeded() {
  if (!refreshInFlight) refreshInFlight = refreshSession().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}
async function refreshSession() {
  const expiresAt = Number(sessionStorage.getItem(KEYS.expiresAt) || 0);
  const refreshToken = sessionStorage.getItem(KEYS.refreshToken);
  if (expiresAt > Math.floor(Date.now() / 1000) + 60) return true;
  if (!refreshToken) return false;

  const result = await cognitoRequest("InitiateAuth", {
    AuthFlow: "REFRESH_TOKEN_AUTH",
    ClientId: CLIENT_ID,
    AuthParameters: { REFRESH_TOKEN: refreshToken }
  });
  if (!result.AuthenticationResult) return false;
  saveSession(result.AuthenticationResult, sessionStorage.getItem(KEYS.email));
  return true;
}

export async function getIdToken() {
  const currentToken = sessionStorage.getItem(KEYS.idToken);
  if (currentToken && await refreshSessionIfNeeded()) {
    return sessionStorage.getItem(KEYS.idToken) || null;
  }
  return null;
}

export async function getAccessToken() {
  const currentToken = sessionStorage.getItem(KEYS.accessToken);
  if (currentToken && await refreshSessionIfNeeded()) {
    return sessionStorage.getItem(KEYS.accessToken) || null;
  }
  return null;
}

export async function forgotCognitoPassword(email) {
  await cognitoRequest("ForgotPassword", {
    ClientId: CLIENT_ID,
    Username: email
  });
  return "If an account exists for that email, Cognito has sent a password-reset code.";
}

export async function confirmCognitoPassword(email, confirmationCode, newPassword) {
  return cognitoRequest("ConfirmForgotPassword", {
    ClientId: CLIENT_ID,
    Username: email,
    ConfirmationCode: confirmationCode,
    Password: newPassword
  });
}

async function unsubscribePushDevice() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  const registration =
    await navigator.serviceWorker.getRegistration();

  const subscription =
    await registration?.pushManager?.getSubscription();

  if (subscription) {
    await subscription.unsubscribe();
  }
}

async function revokePushBeforeSignOut(token) {
  const tasks = [unsubscribePushDevice()];

  if (token) {
    tasks.push(
      apiDeleteProtected("/push/subscriptions", token)
    );
  }

  let timer;

  try {
    const results = await Promise.race([
      Promise.allSettled(tasks),

      new Promise(resolve => {
        timer = setTimeout(() => resolve(null), 5000);
      })
    ]);

    if (!results || results.some(
      result => result.status === "rejected"
    )) {
      console.warn("Push subscription cleanup incomplete.");
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function signOutOfCognito() {
  const accessToken = sessionStorage.getItem(KEYS.accessToken);

  try {
    await revokePushBeforeSignOut(accessToken);

    if (accessToken) {
      await cognitoRequest("GlobalSignOut", {
        AccessToken: accessToken
      });
    }
  } catch (error) {
    console.warn("Cognito sign-out failed.", error);
  } finally {
    Object.values(KEYS).forEach(key => sessionStorage.removeItem(key));
    sessionStorage.removeItem("ttuMarketplaceProfile");
  }
}

export async function requireCognitoSession() {
  let token = null;
  try { token = await getAccessToken(); } catch (error) {
    console.warn("Cognito session refresh failed.", error);
  }
  if (!token) {
    await signOutOfCognito();
    window.location.replace("index.html");
    throw new Error("Please sign in to continue.");
  }
  return token;
}

export async function changeCognitoPassword(previous, proposed) {
  const token = await requireCognitoSession();
  return cognitoRequest("ChangePassword", {AccessToken:token, PreviousPassword:previous, ProposedPassword:proposed});
}
export async function globalSignOutStrict() {
  const token = await requireCognitoSession();

  await revokePushBeforeSignOut(token);

  await cognitoRequest("GlobalSignOut", {
    AccessToken: token
  });

  Object.values(KEYS).forEach(key => sessionStorage.removeItem(key));
  sessionStorage.removeItem("ttuMarketplaceProfile");
}

// Local cleanup only; do not revoke all the user's other sessions.
export function clearCognitoSession() {
  Object.values(KEYS).forEach(key => sessionStorage.removeItem(key));
  sessionStorage.removeItem("ttuMarketplaceProfile");
}
