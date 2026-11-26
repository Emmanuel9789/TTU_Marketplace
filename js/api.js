const API_URL =
  "https://5zlby4eoak.execute-api.us-east-1.amazonaws.com/dev";

export async function apiPost(endpoint, data) {
  const response = await fetch(`${API_URL}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });

  const result = await response.json(); 

  if (!response.ok) {
    throw new Error(result.message || "Request failed.");
  }

  return result;
}

export async function requestVerificationCode(email) {
  return apiPost("/request-code", { email });
}

export async function verifyEmailCode(email, code) {
  return apiPost("/verify-code", { email, code });
}