import { renderLoginPage } from "./login-page.js";
import { handlePublishRequest } from "./publish.js";
import { handleCommentRequest } from "./comments.js";

const COOKIE = "docs_session";
const MAX_AGE = 60 * 60 * 24 * 7;
const CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "script-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "object-src 'none'",
].join("; ");

const PUBLIC_FILES = new Set(["/login.css", "/robots.txt"]);

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const path = url.pathname;

  if (path === "/favicon.ico" || path === "/favicon.svg") {
    return favicon();
  }

  if (PUBLIC_FILES.has(path) && context.request.method === "GET") {
    return withSecurity(await context.next(), "public");
  }

  if (path === "/logout" || path === "/logout/") {
    return logout(url);
  }

  if (path === "/login" || path === "/login/") {
    if (context.request.method === "POST") {
      return handleLogin(context.request, context.env, url);
    }
    if (context.request.method !== "GET" && context.request.method !== "HEAD") {
      return text("不支援這個方法。", 405);
    }
    if (await isAuthed(context.request, context.env.SITE_PASSWORD)) {
      return Response.redirect(new URL("/", url), 303);
    }
    const error = url.searchParams.get("error") || (passwordConfigured(context.env.SITE_PASSWORD) ? "" : "config");
    return loginResponse(url, error, safeNext(url.searchParams.get("next")));
  }

  const commentResponse = await handleCommentRequest(
    {
      request: context.request,
      env: context.env,
      isAuthed: () => isAuthed(context.request, context.env.SITE_PASSWORD),
    },
    url,
  );
  if (commentResponse) return withSecurity(commentResponse, "private");

  const publishResponse = await handlePublishRequest(
    {
      request: context.request,
      env: context.env,
      isAuthed: () => isAuthed(context.request, context.env.SITE_PASSWORD),
    },
    url,
  );
  if (publishResponse) return withSecurity(publishResponse, "private");

  if (await isAuthed(context.request, context.env.SITE_PASSWORD)) {
    return withSecurity(await context.next(), "private");
  }

  return unauthorized(context.request, url);
}

function passwordConfigured(secret) {
  return typeof secret === "string" && secret.length > 0;
}

async function isAuthed(request, secret) {
  if (!passwordConfigured(secret)) return false;
  const token = readCookie(request.headers.get("Cookie"), COOKIE);
  if (!token) return false;
  return verifySession(token, secret);
}

async function handleLogin(request, env, url) {
  let form;
  try {
    form = await request.formData();
  } catch {
    return redirectLogin(url, "bad", "/");
  }
  const next = safeNext(form.get("next"));
  const password = form.get("password");
  if (!passwordConfigured(env.SITE_PASSWORD)) return redirectLogin(url, "config", next);
  if (typeof password !== "string" || password.length === 0 || password.length > 256) {
    return redirectLogin(url, "empty", next);
  }
  if (!(await passwordMatches(password, env.SITE_PASSWORD))) {
    return redirectLogin(url, "bad", next);
  }
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const token = await signSession(exp, env.SITE_PASSWORD);
  const headers = new Headers();
  headers.set("Location", new URL(next, url).href);
  headers.set("Set-Cookie", `${COOKIE}=${token}; ${cookieAttrs(url, MAX_AGE)}`);
  headers.set("Cache-Control", "no-store");
  return new Response(null, { status: 303, headers });
}

function redirectLogin(url, error, next) {
  const dest = new URL("/login", url);
  dest.searchParams.set("error", error);
  if (next && next !== "/") dest.searchParams.set("next", next);
  return Response.redirect(dest, 303);
}

function loginResponse(url, error, next) {
  const headers = securityHeaderSet("private");
  headers.set("Content-Type", "text/html; charset=utf-8");
  return new Response(renderLoginPage({ error, next }), { status: 200, headers });
}

function logout(url) {
  const headers = new Headers();
  headers.set("Location", new URL("/login", url).href);
  headers.set("Set-Cookie", `${COOKIE}=; ${cookieAttrs(url, 0)}`);
  headers.set("Cache-Control", "no-store");
  return new Response(null, { status: 303, headers });
}

function unauthorized(request, url) {
  if (wantsHtml(request)) {
    const next = safeNext(url.pathname + url.search);
    const dest = new URL("/login", url);
    if (next !== "/") dest.searchParams.set("next", next);
    return new Response(null, {
      status: 302,
      headers: {
        Location: dest.href,
        "Cache-Control": "no-store",
      },
    });
  }
  return text("需要通行密碼。", 401);
}

function wantsHtml(request) {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const accept = request.headers.get("Accept") || "";
  return accept.includes("text/html");
}

function safeNext(value) {
  if (typeof value !== "string") return "/";
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.length > 512) return "/";
  if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return "/";
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    return "/";
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//")) return "/";
  if (decoded.includes("\\") || decoded.includes("//")) return "/";
  if (/[\u0000-\u001F\u007F]/.test(decoded)) return "/";
  if (/^[a-zA-Z][a-zA-Z+\-.]*:/.test(decoded.slice(1))) return "/";
  if (decoded === "/login" || decoded.startsWith("/login?") || decoded.startsWith("/login/")) return "/";
  return trimmed;
}

function readCookie(header, name) {
  if (!header) return "";
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return "";
}

function cookieAttrs(url, maxAge) {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function passwordMatches(input, secret) {
  const [left, right] = await Promise.all([sha256(input), sha256(secret)]);
  return timingSafeEqual(left, right);
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmac(message, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return base64url(sig);
}

function base64url(buf) {
  let binary = "";
  for (const byte of new Uint8Array(buf)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function signSession(exp, secret) {
  const payload = `v1.${exp}`;
  const sig = await hmac(payload, secret);
  return `${payload}.${sig}`;
}

async function verifySession(token, secret) {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [version, expStr, sig] = parts;
  if (version !== "v1" || !/^\d+$/.test(expStr)) return false;
  const exp = Number(expStr);
  const now = Math.floor(Date.now() / 1000);
  if (exp < now - 30 || exp > now + MAX_AGE + 120) return false;
  const expected = await hmac(`v1.${expStr}`, secret);
  return timingSafeEqual(sig, expected);
}

function timingSafeEqual(left, right) {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return diff === 0;
}

function securityHeaderSet(cache) {
  const headers = new Headers();
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy", CSP);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Permissions-Policy", "interest-cohort=()");
  headers.set("Cache-Control", cache === "public" ? "public, max-age=300" : "private, no-store");
  return headers;
}

async function withSecurity(response, cache) {
  const headers = new Headers(response.headers);
  const security = securityHeaderSet(cache);
  for (const [key, value] of security.entries()) headers.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function favicon() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" fill="#172421"/><text x="16" y="22" text-anchor="middle" font-size="15" font-family="sans-serif" fill="#f4efe6">文</text></svg>`;
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function text(body, status) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
