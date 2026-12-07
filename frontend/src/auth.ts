import Keycloak from "keycloak-js";
import { ServiceError } from "./domain";
import type { Role, Staff } from "./domain";
import { previewStaff } from "./services/preview";

export const mode = import.meta.env.VITE_APP_MODE || "preview";
export const isPreview = mode === "preview";
let keycloak: Keycloak | undefined;
let currentStaff: Staff | null = null;
let sessionNotice = "";
export const getSessionNotice = () => sessionNotice;
const SESSION_KEY = "loa.preview.session.v1";
export const getStaff = () => currentStaff;
function publish(staff: Staff | null) {
  currentStaff = staff;
  window.dispatchEvent(new Event("loa-auth-change"));
}
export async function initializeAuth() {
  if (!["preview", "integrated"].includes(mode))
    throw new Error(
      "VITE_APP_MODE must be preview or integrated. Correct the frontend configuration and restart Vite.",
    );
  if (isPreview) {
    const saved = localStorage.getItem(SESSION_KEY);
    currentStaff =
      saved === "signed-out"
        ? null
        : previewStaff[saved as Role] || previewStaff.LOAN_OFFICER;
    return;
  }
  const url = import.meta.env.VITE_KEYCLOAK_URL;
  const realm = import.meta.env.VITE_KEYCLOAK_REALM;
  const clientId = import.meta.env.VITE_KEYCLOAK_CLIENT_ID;
  if (!url || !realm || !clientId || !import.meta.env.VITE_API_BASE_URL)
    throw new Error(
      "Integrated mode requires the API base URL and all public Keycloak settings. See frontend/.env.example. No preview data has been loaded.",
    );
  keycloak = new Keycloak({ url, realm, clientId });
  keycloak.onAuthLogout = () => publish(null);
  keycloak.onAuthRefreshError = expireSession;
  keycloak.onTokenExpired = () => {
    void keycloak?.updateToken(30).catch(expireSession);
  };
  const authenticated = await keycloak.init({
    onLoad: "check-sso",
    pkceMethod: "S256",
    checkLoginIframe: false,
  });
  if (authenticated) {
    const token = keycloak.tokenParsed!;
    const roles = [
      ...(token.realm_access?.roles || []),
      ...(token.resource_access?.[clientId]?.roles || []),
    ];
    const role = (["BRANCH_MANAGER", "LOAN_OFFICER", "AUDITOR"] as const).find(
      (value) => roles.includes(value),
    );
    if (!role)
      throw new Error(
        "Access denied. Your Keycloak account has no Loan Officer, Branch Manager, or Auditor role. Contact your access administrator.",
      );
    currentStaff = {
      id: token.sub!,
      name: token.name || token.preferred_username || "Staff member",
      role,
      branch:
        typeof token.branch === "string" ? token.branch : "Assigned branch",
    };
  }
}
export function switchPreviewRole(role: Role) {
  if (!isPreview)
    throw new Error(
      "The preview role switcher is unavailable in integrated mode.",
    );
  localStorage.setItem(SESSION_KEY, role);
  publish(previewStaff[role]);
}
export async function signIn() {
  sessionNotice = "";
  if (isPreview) {
    switchPreviewRole("LOAN_OFFICER");
    return;
  }
  await keycloak?.login({ redirectUri: window.location.origin });
}
export async function signOut() {
  sessionNotice = "";
  if (isPreview) {
    localStorage.setItem(SESSION_KEY, "signed-out");
    publish(null);
    return;
  }
  publish(null);
  await keycloak?.logout({ redirectUri: window.location.origin });
}
export async function accessToken() {
  if (!keycloak?.authenticated) {
    expireSession();
    throw new ServiceError(
      "Your session has expired. Sign in again to continue.",
      401,
    );
  }
  try {
    await keycloak.updateToken(30);
  } catch {
    expireSession();
    throw new ServiceError(
      "Your session has expired. Sign in again to continue.",
      401,
    );
  }
  if (!keycloak.token) {
    expireSession();
    throw new ServiceError(
      "A valid access token is unavailable. Sign in again.",
      401,
    );
  }
  return keycloak.token;
}
export function expireSession() {
  sessionNotice = "Your staff session has expired. Sign in again to continue.";
  publish(null);
}
