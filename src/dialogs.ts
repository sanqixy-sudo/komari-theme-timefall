import { t } from "./meridian/i18n";
import { h, icon } from "./meridian/status/dom";
import { komariApi } from "./komari/api";
import { displaySiteName } from "./komari/status";
import type { PublicInfo } from "./komari/types";

export function showLogin(info: PublicInfo) {
  const close = h("button.icon-btn", { type: "button", "aria-label": t("Close") }, icon("close", "sm"));
  const name = h("input", { name: "username", autocomplete: "username", required: true });
  const password = h("input", { name: "password", type: "password", autocomplete: "current-password", required: true });
  const code = h("input", { name: "otp", inputmode: "numeric", autocomplete: "one-time-code", placeholder: "000000" });
  const error = h("p.err", { role: "alert" });
  const submit = h("button.btn.primary", { type: "submit" }, t("Sign in")) as HTMLButtonElement;
  const form = h(
    "form.gate-form",
    h("label.field", h("span", t("Username")), name),
    h("label.field", h("span", t("Password")), password),
    h("label.field", h("span", t("Two-factor code")), code),
    error,
    submit,
  ) as HTMLFormElement;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const fields = new FormData(form);
    submit.disabled = true;
    error.textContent = "";
    try {
      await komariApi.login({
        username: String(fields.get("username") ?? ""),
        password: String(fields.get("password") ?? ""),
        twoFactor: String(fields.get("otp") ?? "").trim(),
      });
      location.reload();
    } catch {
      error.textContent = t("Sign-in failed. Check your credentials and two-factor code.");
    } finally {
      submit.disabled = false;
    }
  });

  const body: HTMLElement[] = [];
  if (!info.disable_password_login) body.push(form);
  if (info.oauth_enable) {
    body.push(
      h("div.gate-oauth", h("a.btn", { href: "/api/oauth" }, icon("lock", "sm"), t("Continue with OAuth"))),
    );
  }
  if (!body.length) {
    body.push(h("div.gate-oauth", h("a.btn", { href: "/admin" }, t("Administration"))));
  }

  const element = h(
    "dialog.timefall-dialog",
    { "aria-label": t("Sign in") },
    h(
      "div.gate.sd-gate-dlg",
      h("header.sd-gate-head", h("div", h("span.sd-eyebrow", displaySiteName(info) || "TIMEFALL"), h("h2", t("Sign in"))), close),
      ...body,
    ),
  ) as HTMLDialogElement;

  close.addEventListener("click", () => element.close());
  element.addEventListener("click", (event) => {
    if (event.target === element) element.close();
  });
  element.addEventListener("close", () => element.remove(), { once: true });
  document.body.append(element);
  element.showModal();
  if (!info.disable_password_login) (name as HTMLInputElement).focus();
}
