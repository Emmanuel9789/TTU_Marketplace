import { readApiResponse } from "./api-errors.js";
const API_URL =
  "https://5zlby4eoak.execute-api.us-east-1.amazonaws.com/dev";


async function protectedRequest(method, endpoint, token, data) {
  const response = await fetch(`${API_URL}${endpoint}`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(data === undefined ? {} : { body: JSON.stringify(data) })
  });
  return readApiResponse(response, endpoint);
}
export const apiGetProtected = (endpoint, token) => protectedRequest("GET", endpoint, token);
export const apiPutProtected = (endpoint, data, token) => protectedRequest("PUT", endpoint, token, data);
export const apiPostProtected = (endpoint, data, token) => protectedRequest("POST", endpoint, token, data);
export const apiDeleteProtected = (endpoint, token) => protectedRequest("DELETE", endpoint, token);
