/**
 * OpenCode Auth Worker — adds persistent cookie-based login in front of Basic Auth.
 * 
 * Flow:
 * 1. Check for valid session cookie
 * 2. If no cookie, show login page (or accept Basic Auth for API clients)
 * 3. On successful login, set 1-year cookie
 * 4. Forward all requests to origin with Basic Auth
 */

const ORIGIN = "https://9189a7d23f8359e3.twcyehhsxvgn.opentunnel.xyz";
const BASIC_USER = "opencode";
const BASIC_PASS = process.env.BASIC_PASS ?? "";
// Set via `wrangler secret put BASIC_PASS` (push protection blocks literal tokens in git).
const COOKIE_NAME = "oc_session";
const SESSION_TTL = 365 * 24 * 60 * 60; // 1 year in seconds

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const cookie = request.headers.get("Cookie") || "";
    const sessionToken = getCookie(cookie, COOKIE_NAME);

    // API requests: accept Basic Auth directly (for CLI/API clients)
    if (url.pathname.startsWith("/api/")) {
      const auth = request.headers.get("Authorization");
      if (auth && auth.startsWith("Basic ")) {
        // Valid Basic Auth — forward it
        return fetchOrigin(request, auth);
      }
      // No Basic Auth — check session cookie
      if (sessionToken && await validateSession(sessionToken, env)) {
        return fetchOrigin(request, `Basic ${btoa(`${BASIC_USER}:${BASIC_PASS}`)}`);
      }
      // No valid auth — return 401
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Web UI requests: check session cookie
    if (sessionToken && await validateSession(sessionToken, env)) {
      return fetchOrigin(request, `Basic ${btoa(`${BASIC_USER}:${BASIC_PASS}`)}`);
    }

    // No valid session — show login page
    return showLogin(request, url);
  },
};

async function fetchOrigin(request, authHeader) {
  const url = new URL(request.url);
  const originUrl = ORIGIN + url.pathname + url.search;
  
  const headers = new Headers(request.headers);
  headers.set("Authorization", authHeader);
  headers.delete("Host");
  headers.delete("Cookie");

  const response = await fetch(originUrl, {
    method: request.method,
    headers,
    body: request.method !== "GET" && request.method !== "HEAD" ? request.body : undefined,
  });

  // Copy response, remove any Set-Cookie from origin
  const newResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
  newResponse.headers.delete("Set-Cookie");
  newResponse.headers.delete("WWW-Authenticate");
  
  return newResponse;
}

async function showLogin(request, url) {
  // Check if this is a login form submission
  if (request.method === "POST" && url.pathname === "/login") {
    const formData = await request.formData();
    const password = formData.get("password");
    
    if (password === BASIC_PASS) {
      // Successful login — generate session token and set cookie
      const sessionToken = await createSessionToken(env);
      const response = new Response(null, {
        status: 302,
        headers: {
          "Location": "/",
          "Set-Cookie": `${COOKIE_NAME}=${sessionToken}; Max-Age=${SESSION_TTL}; Path=/; HttpOnly; Secure; SameSite=Lax`,
        },
      });
      return response;
    }
    
    // Failed login — show login page with error
    return renderLogin("Invalid password");
  }

  // GET /login or any other path without valid session — show login page
  return renderLogin();
}

function renderLogin(error = null) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>OpenCode Login</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .login-box {
      background: white;
      border-radius: 12px;
      box-shadow: 0 20px 60px rgba(0,0,0,0.3);
      padding: 40px;
      max-width: 400px;
      width: 100%;
    }
    h1 {
      font-size: 24px;
      margin-bottom: 10px;
      color: #1a202c;
    }
    p {
      color: #718096;
      margin-bottom: 30px;
      font-size: 14px;
    }
    input[type="password"] {
      width: 100%;
      padding: 12px;
      border: 2px solid #e2e8f0;
      border-radius: 8px;
      font-size: 16px;
      margin-bottom: 20px;
      transition: border-color 0.2s;
    }
    input[type="password"]:focus {
      outline: none;
      border-color: #667eea;
    }
    button {
      width: 100%;
      padding: 12px;
      background: #667eea;
      color: white;
      border: none;
      border-radius: 8px;
      font-size: 16px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.2s;
    }
    button:hover {
      background: #5a67d8;
    }
    .error {
      background: #fed7d7;
      color: #c53030;
      padding: 12px;
      border-radius: 8px;
      margin-bottom: 20px;
      font-size: 14px;
    }
  </style>
</head>
<body>
  <div class="login-box">
    <h1>OpenCode</h1>
    <p>Enter your password to continue</p>
    ${error ? `<div class="error">${error}</div>` : ""}
    <form method="POST" action="/login">
      <input type="password" name="password" placeholder="Password" autofocus required>
      <button type="submit">Sign in</button>
    </form>
  </div>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html;charset=UTF-8" },
  });
}

async function createSessionToken(env) {
  // Generate a random session token and store it in KV
  const token = crypto.randomUUID() + crypto.randomUUID();
  const expiry = Date.now() + SESSION_TTL * 1000;
  
  await env.SESSIONS.put(`session:${token}`, expiry.toString(), {
    expirationTtl: SESSION_TTL,
  });
  
  return token;
}

async function validateSession(token, env) {
  // Check if token exists and hasn't expired
  const expiry = await env.SESSIONS.get(`session:${token}`);
  if (!expiry) return false;
  
  const expiryTime = parseInt(expiry, 10);
  if (Date.now() > expiryTime) {
    // Expired — clean up
    await env.SESSIONS.delete(`session:${token}`);
    return false;
  }
  
  return true;
}

function getCookie(cookieHeader, name) {
  const cookies = cookieHeader.split(";");
  for (const cookie of cookies) {
    const [key, value] = cookie.trim().split("=");
    if (key === name) return value;
  }
  return null;
}