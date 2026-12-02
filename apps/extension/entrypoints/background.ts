import { defineBackground } from "wxt/utils/define-background";
import { browser } from "wxt/browser";

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  });
  browser.windows.onRemoved.addListener((windowId) => {
    void browser.storage.session.remove("pilot-draft:" + windowId);
  });
});
