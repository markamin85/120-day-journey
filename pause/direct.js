// This document runs alone. It never loads the dashboard, analytics or sign-in SDK.
import { openStore } from "./storage.js?v=mobile3";

const dashboard = "./?tools=full&v=mobile3";
function backToDashboard() {
  location.replace(dashboard);
}
function consumeLaunch() {
  // A single-use account selector, never a credential or decryption key.
  const key = "journey-tools-launch-v1";
  const context = JSON.parse(sessionStorage.getItem(key));
  sessionStorage.removeItem(key);
  const age = Date.now() - context?.at;
  if (!Number.isFinite(age) || age < 0 || age > 60000) return null;
  if (context.uid !== null && (typeof context.uid !== "string" || !context.uid)) return null;
  if (!["home", "pause", "calendar", "library", "import", "nights", "privacy"].includes(context.target))
    return null;
  return context;
}
window.addEventListener("DOMContentLoaded", async () => {
  const message = document.querySelector("#opening p");
  if (window !== top || window.opener || !isSecureContext || !window.crypto?.subtle) {
    message.textContent = "Open the dashboard in a regular Safari tab to use your private tools.";
    return;
  }
  try {
    if (
      typeof fullCalendar !== "function" ||
      typeof library !== "function" ||
      typeof Vault === "undefined" ||
      !document.querySelector('link[rel="stylesheet"]').sheet
    )
      throw new Error();
    const launch = consumeLaunch();
    if (!launch) {
      message.textContent = "Return to the dashboard and choose a tool to continue.";
      return;
    }
    directStore = openStore(launch.uid);
    signedIn = Boolean(launch.uid);
    directStore.profile = signedIn && typeof launch.first === "string" ? launch.first.slice(0, 40) : "";
    directStore.exit = backToDashboard;
    $("#returnDashboard").onclick = backToDashboard;
    $("#directBreath").onclick = () => enter("pause").catch(showError);
    $("#planCheck").onchange = async (event) => {
      const value = event.target.checked;
      mirror();
      try {
        await updatePlan(value);
      } catch (error) {
        showError(error);
      }
    };
    window.addEventListener(
      "pagehide",
      () => {
        // A cached page must not restore unlocked contents on Back.
        stop();
        showing++;
        directStore.close();
        firstName = "";
        key = data = session = directStore = null;
        document.body.replaceChildren();
      },
      { once: true },
    );
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) backToDashboard();
    });
    $("#opening").hidden = true;
    $("#directHome").hidden = false;
    await enter(launch.target);
  } catch {
    document.querySelector("#opening").hidden = false;
    message.textContent = "Tools could not open. Return to your dashboard and try again.";
  }
});
