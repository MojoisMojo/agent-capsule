// Injected into a selected site's work tab. Only use visible site controls.
// Text in a chat, a missing sidebar or a slow document cannot establish logout.
export function signInStatus(site, waiting = false, expectedAccount = null) {
  if (location.origin !== site || document.readyState === "loading") return;
  const status = performance.getEntriesByType("navigation")[0]?.responseStatus;
  if (status >= 400 && status !== 401 || !navigator.onLine) return;
  const markers = {
    "https://chatgpt.com": '[data-testid="login-button"],[data-testid="login-button-sidebar"],a[href^="/auth/login"]',
    "https://gemini.google.com": '[data-test-id="sign-in-button"],[data-test-id="mavatar-sign-in-button"],[data-testid="shell-signed-out-top-bar-actions"]',
    "https://www.doubao.com": '[data-testid="to_login_button"]',
  }[site];
  if (!markers) return;
  const ignore = '[hidden],[inert],[contenteditable="true"],pre,code,' +
    '[data-message-author-role],[data-turn-key],[data-turn],[data-user-message-bubble],.markdown,' +
    '[data-testid="union_message"],.flow-markdown-body,user-query,model-response,message-content';
  const visible = node => {
    if (node.closest(ignore) || !node.checkVisibility({opacityProperty:true,visibilityProperty:true})) return false;
    const hidden = node.closest('[aria-hidden="true"]');
    // Doubao's download promotion marks the entire main pane aria-hidden
    // while the signed-out control remains visible underneath.
    return !hidden || hidden.matches("main") && node.matches('[data-testid="to_login_button"]') &&
      document.querySelector('[role="dialog"]');
  };
  const shown = selector => [...document.querySelectorAll(selector)].some(visible);
  if (shown('#challenge-form,#challenge-running,#challenge-stage,iframe[src*="captcha"]')) return;
  const login = shown(markers) ||
    [...document.querySelectorAll('button,[role="button"],header a,[role="dialog"] a')].some(node =>
      /^(?:log in|sign in|登录|登入|登陆|立即登录)$/i.test(node.textContent.trim()) &&
      !node.closest('a[href*="/c/"],a[href*="/app/"],a[href*="/chat/"],[data-conversation-id],.conversation-title') && visible(node));
  if (login || status === 401 || site === "https://chatgpt.com" && location.pathname === "/auth/login") return {reason:"login"};
  if (!waiting || shown('input[type="password"],input[autocomplete="one-time-code"],[role="dialog"],[aria-modal="true"]')) return;
  // During OAuth the tab can visit another origin or a same-site login
  // form. Wait for the site's normal chat UI before handing it back.
  const chatPage = site === "https://chatgpt.com" ? /^\/(?:g\/[\w-]+\/)?(?:c\/[\w-]+\/?)?$/ :
    site === "https://gemini.google.com" ? /^\/(?:u\/\d+\/)?(?:app|gem\/[a-f0-9]+)(?:\/[\w-]+)?\/?$/ :
    /^\/chat(?:\/(?:bot\/chat\/)?\d+)?\/?$/;
  if (!chatPage.test(location.pathname)) return;
  const account = '[data-testid="accounts-profile-button"],[data-testid="profile-button"],' +
    'a[aria-label^="Google Account"],a[aria-label^="Google 帐号"],[data-testid="user-avatar"]';
  const messages = '[data-message-author-role],[data-turn-key],user-query,model-response,[data-testid="union_message"]';
  const transcript = [...document.querySelectorAll(messages)].some(node =>
    !node.closest('[hidden],[inert],[aria-hidden="true"]') && node.checkVisibility({opacityProperty:true,visibilityProperty:true}));
  const result = {document:performance.timeOrigin, ready:shown(account) || transcript};
  if (result.ready || site !== "https://gemini.google.com") return result;

  // A localized Gemini home can have no recognizable account label or
  // chat links until the rail opens. The menu itself is not proof of login.
  const home = /^(\/(?:u\/\d+\/)?)app\/?$/.exec(location.pathname);
  if (!home || expectedAccount && home[1] !== expectedAccount ||
      new URL(location.href).searchParams.has("authuser")) return result;
  const rail = 'chat-app-side-nav-menu-button > side-nav-sparkle-button > button[data-test-id="side-nav-sparkle-button"][aria-expanded="false"]';
  const menu = 'button[data-test-id="side-nav-menu-button"][aria-expanded="false"]';
  const toggle = [...document.querySelectorAll(menu + "," + rail)].find(node =>
    visible(node) && !node.form && !node.closest('form,[contenteditable],:disabled,[aria-disabled="true"]') &&
    (!node.closest("main") || node.matches(rail)));
  // Polling must not keep clicking a slow or unresponsive control.
  const tried = globalThis.capsuleSignInMenus ??= new WeakSet();
  if (toggle && !tried.has(toggle)) {
    tried.add(toggle);
    toggle.click();
  }
  return result;
}
