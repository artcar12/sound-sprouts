import type { Entry } from "../index";

/**
 * Wording of the installable app and offline practice (SPEC 19.1, TASK-21): the Install
 * section in Settings, the update prompt, the sync indicator (parent mode, the kid-mode parent
 * menu, the login screen) and kid mode's offline start. Nothing here names a clinical idea, so
 * it lives in the common part and reads the same in both term sets.
 */
export const pwaText = {
  "pwa.install.title": "Install the app",
  "pwa.install.intro": "Add Sound Sprouts to your home screen. It opens full screen, like any other app.",
  "pwa.install.button": "Install Sound Sprouts",
  "pwa.install.installed": "Sound Sprouts is installed on this device.",
  "pwa.install.iosSteps": "Steps to add it to the home screen",
  "pwa.install.ios.share": "Tap the Share button (the square with an arrow pointing up).",
  "pwa.install.ios.add": "Scroll down and tap Add to Home Screen.",
  "pwa.install.ios.confirm": "Tap Add.",
  "pwa.install.ios.safari": "On iPhone and iPad, do this in Safari.",
  "pwa.install.other": "Look in your browser's menu for Install app or Add to Home Screen.",
  "pwa.install.offline":
    "Practice needs the internet to start. Once a session has started, it keeps going without a connection, and the tries are sent when you're back online.",

  "pwa.update.ready": "A new version of Sound Sprouts is ready.",
  "pwa.update.reload": "Reload",

  "sync.label": "Practice saving",
  "sync.waiting": {
    one: "{count} practice try is saved on this device and not sent yet.",
    other: "{count} practice tries are saved on this device and not sent yet.",
  },
  "sync.finishing": "A practice session is saved on this device and not sent yet.",
  "sync.sending": "Sending now.",
  "sync.offline": "You're offline. It sends when you're back online.",
  "sync.retrying": "Couldn't reach the server. Trying again soon.",
  "sync.signIn": "Sign in again to send it.",
  "sync.signInFromParent": "Go back to the parent area and sign in again to send it.",
  "sync.signInButton": "Sign in",
  "sync.lastSync": "Last sent {time}.",
  "sync.refused": {
    one: "The server refused {count} practice try, so it isn't saved. Try sending it again, or discard it.",
    other: "The server refused {count} practice tries, so they aren't saved. Try sending them again, or discard them.",
  },
  "sync.refusedRetry": "Try sending again",
  "sync.refusedDiscard": "Discard",
  "sync.refusedDiscardConfirm": {
    one: "Discard {count} practice try? It won't be saved.",
    other: "Discard {count} practice tries? They won't be saved.",
  },

  // Sign-out with tries still on the device (TASK-37). The tries stay; this only says so.
  "sync.signOut.waiting": {
    one: "{count} practice try isn't sent yet. It stays on this device and is sent after the next sign-in.",
    other: "{count} practice tries aren't sent yet. They stay on this device and are sent after the next sign-in.",
  },
  "sync.signOut.finishing": "A practice session isn't sent yet. It stays on this device and is sent after the next sign-in.",
  "sync.signOut.refused": {
    one: "{count} practice try the server refused stays on this device until you send it again or discard it.",
    other: "{count} practice tries the server refused stay on this device until you send them again or discard them.",
  },
  "sync.signOut.otherHousehold": "If someone signs in to another household here, they can't be sent there.",
  "sync.signOut.confirm": "Sign out anyway",

  "login.syncWaiting": {
    one: "{count} practice try is waiting on this device. It's sent after you sign in.",
    other: "{count} practice tries are waiting on this device. They're sent after you sign in.",
  },

  "kid.offline.title": "We need the internet to start",
  "kid.offline.body":
    "Practice needs a connection to get today's words ready. Once it has started, it keeps going without one.",
  "kid.menu.localSummary": "{attempts} tries on this device: {correct} correct, {close} close, {notYet} not yet.",
  "kid.menu.syncLater":
    "Saved on this device. The full summary and any suggestions come once the tries are sent.",
  "error.offline": "You're offline. Connect to the internet to open Sound Sprouts.",
} satisfies Record<string, Entry>;
