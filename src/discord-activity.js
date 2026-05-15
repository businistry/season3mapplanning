import { DiscordSDK } from "@discord/embedded-app-sdk";

const config = window.SEASON3_ACTIVITY_CONFIG || {};

function setDiscordStatus(label, tone = "offline") {
  const status = document.querySelector("[data-discord-status]");
  if (!status) return;
  status.textContent = label;
  status.className = `sync-status ${tone}`;
}

async function bootDiscordActivity() {
  if (!config.discordClientId) {
    setDiscordStatus("Web", "offline");
    return;
  }
  if (window.self === window.top) {
    setDiscordStatus("Browser", "offline");
    return;
  }
  try {
    setDiscordStatus("Discord", "connecting");
    const discordSdk = new DiscordSDK(config.discordClientId);
    await discordSdk.ready();
    window.SEASON3_DISCORD_SDK = discordSdk;
    setDiscordStatus("Discord ready", "live");
    window.dispatchEvent(new CustomEvent("season3:discord-ready", { detail: { discordSdk } }));
  } catch (error) {
    setDiscordStatus("Discord error", "offline");
    console.error("Discord Activity failed to start", error);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootDiscordActivity);
} else {
  bootDiscordActivity();
}
