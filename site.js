(() => {
  const form = document.querySelector(".application-form");
  if (!form) return;
  const config = window.BUSINESS360_FORM_CONFIG || {};
  const status = document.querySelector("#form-status");
  const phone = form.querySelector('[name="phone"]');
  const fieldset = form.querySelector("fieldset");
  const button = form.querySelector("button");
  form.setAttribute("aria-describedby", "form-status");
  const reviewNote = document.querySelector("#review-note");
  if (reviewNote) reviewNote.hidden = true;
  button.type = "submit";
  let sending = false, requestId = "", signature = "", widgetId = null;
  let startedAt = performance.now();
  const originalLabel = "Оставить заявку";

  function show(message, state) {
    status.dataset.state = state;
    status.setAttribute("role", state === "error" ? "alert" : "status");
    status.textContent = message;
  }
  function normalizePhone(value) {
    const raw = value.trim(), digits = raw.replace(/\D/g, "");
    if (digits.length === 10) return "+7" + digits;
    if (digits.length === 11 && /^[78]/.test(digits)) return "+7" + digits.slice(1);
    return raw.startsWith("+") ? "+" + digits : raw;
  }
  function checkPhone() {
    const valid = /^\+[1-9]\d{9,14}$/.test(normalizePhone(phone.value));
    phone.setCustomValidity(valid ? "" : "Проверьте телефон с кодом страны, например +7 900 123-45-67.");
    phone.setAttribute("aria-invalid", String(!valid && phone.value.length > 0));
  }
  phone.addEventListener("input", checkPhone);
  phone.addEventListener("blur", () => { phone.value = normalizePhone(phone.value); checkPhone(); });

  let endpoint;
  try {
    endpoint = new URL(config.endpoint);
    const local = location.hostname === "localhost" || location.hostname === "127.0.0.1";
    const allowedHttpPage = config.allowHttpPage === true && location.protocol === "http:" &&
      ["xn--360-9cdulg5byb.online", "www.xn--360-9cdulg5byb.online"].includes(location.hostname);
    if ((!window.isSecureContext && !local && !allowedHttpPage) || (endpoint.protocol !== "https:" && !(local && endpoint.protocol === "http:")) ||
      endpoint.username || endpoint.password || endpoint.search || endpoint.hash) throw new Error();
  } catch { endpoint = null; }
  const ready = config.enabled === true && endpoint && typeof config.consentVersion === "string" && config.consentVersion.length > 0;
  fieldset.disabled = !ready;
  button.disabled = !ready;
  if (!ready) {
    show("Приём заявок скоро откроется.", "pending");
    form.addEventListener("submit", event => event.preventDefault());
    return;
  }
  show("", "idle");

  const trapLabel = document.createElement("label");
  trapLabel.className = "form-honeypot";
  trapLabel.setAttribute("aria-hidden", "true");
  trapLabel.textContent = "Ваш сайт";
  const trap = document.createElement("input");
  trap.name = "website";
  trap.tabIndex = -1;
  trap.autocomplete = "off";
  trapLabel.append(trap);
  fieldset.prepend(trapLabel);

  if (config.turnstileSiteKey) {
    const container = document.createElement("div");
    container.className = "form-captcha";
    button.before(container);
    const script = document.createElement("script");
    script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.onload = () => {
      try {
        widgetId = window.turnstile.render(container, { sitekey: config.turnstileSiteKey, action: "application", theme: "dark",
          "error-callback": () => show("Проверка временно недоступна. Попробуйте позже.", "error") });
      } catch { show("Проверка временно недоступна. Попробуйте позже.", "error"); }
    };
    script.onerror = () => show("Проверка временно недоступна. Попробуйте позже.", "error");
    document.head.append(script);
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    checkPhone();
    if (sending || !form.reportValidity()) return;
    phone.value = normalizePhone(phone.value);
    const values = new FormData(form);
    const body = {
      name: values.get("name"), city: values.get("city"), center: values.get("center"),
      phone: phone.value, consent: values.get("consent") === "on", consent_version: config.consentVersion,
    };
    const currentSignature = JSON.stringify(body);
    if (!requestId || currentSignature !== signature) {
      if (typeof crypto.randomUUID === "function") requestId = crypto.randomUUID();
      else {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        bytes[6] = (bytes[6] & 15) | 64;
        bytes[8] = (bytes[8] & 63) | 128;
        const hex = [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
        requestId = [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join("-");
      }
      signature = currentSignature;
    }
    body.request_id = requestId;
    body.website = trap.value;
    body.elapsed_ms = Math.round(performance.now() - startedAt);
    if (config.turnstileSiteKey) {
      body.captcha_token = widgetId !== null ? window.turnstile?.getResponse(widgetId) : "";
      if (!body.captcha_token) { show("Завершите проверку перед отправкой.", "error"); return; }
    }
    sending = true;
    fieldset.disabled = true;
    button.disabled = true;
    button.textContent = "Отправляем…";
    form.setAttribute("aria-busy", "true");
    show("Отправляем заявку…", "pending");
    try {
      const result = await fetch(endpoint.href, { method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(25000) });
      if (!result.headers.get("content-type")?.includes("application/json")) throw new Error("invalid_response");
      const data = await result.json();
      if (!result.ok || data.ok !== true) {
        if (result.status === 409) { requestId = ""; signature = ""; }
        show(data.message || "Не удалось отправить заявку. Попробуйте ещё раз.", "error");
        return;
      }
      form.reset();
      phone.setCustomValidity("");
      phone.removeAttribute("aria-invalid");
      requestId = ""; signature = ""; startedAt = performance.now();
      show("Заявка получена. Мы свяжемся с вами.", "success");
      status.tabIndex = -1;
      status.focus({ preventScroll: true });
    } catch {
      show("Не удалось получить подтверждение. Попробуйте отправить заявку ещё раз.", "error");
    } finally {
      if (config.turnstileSiteKey && widgetId !== null) window.turnstile?.reset(widgetId);
      sending = false;
      fieldset.disabled = false;
      button.disabled = false;
      button.textContent = originalLabel;
      form.setAttribute("aria-busy", "false");
    }
  });
})();
