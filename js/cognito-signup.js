// Public client of the production marketplace pool. No AWS credentials or client secret.
import { REGION, CLIENT_ID } from "./cognito-auth.js";
const ENDPOINT = `https://cognito-idp.${REGION}.amazonaws.com/`;
export const PENDING_EMAIL = "ttuCognitoSignupPendingEmail";

export const normalizeEmail = value => String(value || "").trim().toLowerCase();
export const isTtuEmail = value => /^[^\s@]+@ttu\.edu$/.test(normalizeEmail(value));

const messages = {
  CodeMismatchException: "Incorrect verification code. Check your email and try again.",
  ExpiredCodeException: "That code has expired. Request a new code.",
  UsernameExistsException: "An account with this email already exists. If you haven't verified it, use the verification page. Otherwise, sign in.",
  UserNotConfirmedException: "Your account is not verified yet. Open the verification page.",
  UserNotFoundException: "No account found. Start with signup.",
  NotAuthorizedException: "This request could not be completed. Check your login or account status.",
  InvalidPasswordException: "Choose a password that meets the Cognito password policy, including uppercase, lowercase, a number and a symbol.",
  UserLambdaValidationException: "Signup was rejected. Use your TTU email or contact support.",
  TooManyRequestsException: "Too many requests. Wait before trying again.",
  LimitExceededException: "The request limit was reached. Try again later.",
  CodeDeliveryFailureException: "Cognito could not send the verification email. Try again later.",
  InvalidParameterException: "The request was not accepted. Check your details or contact support.",
  InvalidLambdaResponseException: "Registration is temporarily unavailable. Please try again later.",
  UnexpectedLambdaException: "Registration is temporarily unavailable. Please try again later.",
  PasswordResetRequiredException: "This account requires a password reset before signing in."
};

async function request(operation, body) {
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-amz-json-1.1",
        "X-Amz-Target": `AWSCognitoIdentityProviderService.${operation}`
      },
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error("Unable to reach Cognito. Check your internet connection and try again.");
  }
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Cognito returned an unexpected response. Try again later.");
  }
  if (!response.ok) {
    const code = String(result.__type || result.code || "").split("#").pop();
    const error = new Error(messages[code] || "Cognito could not complete the request. Please try again.");
    error.code = code;
    throw error;
  }
  return result;
}

export async function signup(email, password) {
  email = normalizeEmail(email);
  if (!isTtuEmail(email)) throw new Error("Please enter a valid @ttu.edu email address.");
  return request("SignUp", {
    ClientId: CLIENT_ID,
    Username: email,
    Password: password,
    UserAttributes: [{ Name: "email", Value: email }]
  });
}

export function confirmSignup(email, code) {
  return request("ConfirmSignUp", {
    ClientId: CLIENT_ID,
    Username: normalizeEmail(email),
    ConfirmationCode: code,
    ForceAliasCreation: false
  });
}

export function resendCode(email) {
  return request("ResendConfirmationCode", {
    ClientId: CLIENT_ID,
    Username: normalizeEmail(email)
  });
}
