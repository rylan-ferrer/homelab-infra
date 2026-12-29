(function () {
  "use strict";

  if (window.__tdarrTranscodeUiInit) {
    return;
  }
  window.__tdarrTranscodeUiInit = true;

  var STYLE_ID = "jf-tdarr-transcode-style";
  var DETAIL_BAR_CLASS = "jftd-detail-bar";
  var EDITOR_BAR_CLASS = "jftd-editor-bar";
  var TRANSCODE_TAG_RE = /^transcode(?:-(?:anime|4k))?$/i;

  var PROFILES = [
    {
      key: "off",
      tag: null,
      label: "Off",
      editorLabel: "Off",
      title: "Disable auto-transcoding for this show"
    },
    {
      key: "qsv",
      tag: "transcode",
      label: "QSV HEVC",
      editorLabel: "transcode",
      title: "Tag: transcode - Intel QSV HEVC 10-bit (fast, low CPU)"
    },
    {
      key: "anime",
      tag: "transcode-anime",
      label: "Anime x265",
      editorLabel: "transcode-anime",
      title: "Tag: transcode-anime - CPU libx265 10-bit (best compression for 2D animation)"
    },
    {
      key: "4k",
      tag: "transcode-4k",
      label: "4K HDR",
      editorLabel: "transcode-4k",
      title: "Tag: transcode-4k - Compress 4K HDR > 9 Mbps down to ~7 Mbps QSV 10-bit"
    }
  ];

  var lastCheckedPage = null;
  var lastCheckedItemId = null;
  var pendingItemId = null;
  var syncTimer = null;
  var editorTagObservers = new WeakMap();

  function isTranscodeTag(tag) {
    return TRANSCODE_TAG_RE.test(String(tag || "").trim());
  }

  function detectProfileFromTags(tags) {
    var list = Array.isArray(tags) ? tags : [];
    var lowered = {};
    for (var i = 0; i < list.length; i += 1) {
      lowered[String(list[i] || "").trim().toLowerCase()] = true;
    }
    if (lowered["transcode-4k"]) {
      return "4k";
    }
    if (lowered["transcode-anime"]) {
      return "anime";
    }
    if (lowered["transcode"]) {
      return "qsv";
    }
    return "off";
  }

  function getProfileByKey(key) {
    for (var i = 0; i < PROFILES.length; i += 1) {
      if (PROFILES[i].key === key) {
        return PROFILES[i];
      }
    }
    return PROFILES[0];
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) {
      return;
    }
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = [
      ".jftd-bar {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 8px 10px;",
      "  margin: 0.75em 0 1em;",
      "  padding: 10px 14px;",
      "  border-radius: 10px;",
      "  background: rgba(255, 255, 255, 0.06);",
      "  border: 1px solid rgba(245, 158, 11, 0.25);",
      "  backdrop-filter: blur(8px);",
      "  font-size: 0.9em;",
      "}",
      ".jftd-editor-bar {",
      "  margin: 0.5em 0 0.75em;",
      "}",
      ".jftd-label {",
      "  font-weight: 600;",
      "  color: rgba(255, 255, 255, 0.9);",
      "  margin-right: 2px;",
      "  white-space: nowrap;",
      "}",
      ".jftd-pills {",
      "  display: flex;",
      "  flex-wrap: wrap;",
      "  align-items: center;",
      "  gap: 6px;",
      "}",
      ".jftd-pill {",
      "  appearance: none;",
      "  -webkit-appearance: none;",
      "  border: 1px solid rgba(255, 255, 255, 0.2);",
      "  background: rgba(255, 255, 255, 0.08);",
      "  color: rgba(255, 255, 255, 0.9);",
      "  border-radius: 999px;",
      "  padding: 5px 12px;",
      "  font-size: 0.85em;",
      "  line-height: 1.2;",
      "  cursor: pointer;",
      "  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;",
      "}",
      ".jftd-pill:hover:not(:disabled) {",
      "  background: rgba(245, 158, 11, 0.22);",
      "  border-color: rgba(245, 158, 11, 0.65);",
      "}",
      ".jftd-pill.is-active {",
      "  background: #f59e0b;",
      "  border-color: #f59e0b;",
      "  color: #111827;",
      "  font-weight: 600;",
      "}",
      ".jftd-pill:disabled {",
      "  opacity: 0.55;",
      "  cursor: wait;",
      "}",
      ".jftd-status {",
      "  font-size: 0.82em;",
      "  color: rgba(255, 255, 255, 0.72);",
      "  margin-left: 4px;",
      "}",
      ".jftd-status.is-error {",
      "  color: #ff8a80;",
      "}"
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
  }

  function getApiClient() {
    var api = window.ApiClient;
    if (!api || typeof api.getCurrentUserId !== "function") {
      return null;
    }
    var userId = api.getCurrentUserId();
    if (!userId) {
      return null;
    }
    return { api: api, userId: userId };
  }

  function getCurrentItemIdFromUrl() {
    var hash = window.location.hash || "";
    var qIndex = hash.indexOf("?");
    if (qIndex !== -1 && hash.indexOf("details") !== -1) {
      var hashParams = new URLSearchParams(hash.slice(qIndex + 1));
      var hid = hashParams.get("id");
      if (hid) {
        return hid;
      }
    }
    if (window.location.search && window.location.pathname.indexOf("details") !== -1) {
      var searchParams = new URLSearchParams(window.location.search);
      var sid = searchParams.get("id");
      if (sid) {
        return sid;
      }
    }
    return null;
  }

  function setActivePill(bar, activeKey) {
    var buttons = bar.querySelectorAll(".jftd-pill");
    for (var i = 0; i < buttons.length; i += 1) {
      var btn = buttons[i];
      if (btn.getAttribute("data-profile") === activeKey) {
        btn.classList.add("is-active");
        btn.setAttribute("aria-pressed", "true");
      } else {
        btn.classList.remove("is-active");
        btn.setAttribute("aria-pressed", "false");
      }
    }
  }

  function setBarDisabled(bar, disabled) {
    var buttons = bar.querySelectorAll(".jftd-pill");
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].disabled = disabled;
    }
  }

  function saveUpdatedItem(api, itemId, item) {
    // ApiClient.prototype.updateItem(item) takes 1 argument in Jellyfin Web 13.0;
    // POST directly to Items/{itemId} so both legacy and SDK clients work reliably.
    return Promise.resolve(
      api.ajax({
        type: "POST",
        url: api.getUrl("Items/" + itemId),
        data: JSON.stringify(item),
        contentType: "application/json"
      })
    );
  }

  function removeStaleDetailBars(exceptBar) {
    var existing = document.querySelectorAll("." + DETAIL_BAR_CLASS);
    for (var i = 0; i < existing.length; i += 1) {
      if (existing[i] !== exceptBar && existing[i].parentNode) {
        existing[i].parentNode.removeChild(existing[i]);
      }
    }
  }

  function buildDetailBar(itemId, initialTags) {
    var bar = document.createElement("div");
    bar.className = "jftd-bar " + DETAIL_BAR_CLASS;
    bar.setAttribute("data-item-id", itemId);

    var label = document.createElement("span");
    label.className = "jftd-label";
    label.textContent = "Auto-Transcode:";
    bar.appendChild(label);

    var pillsWrap = document.createElement("div");
    pillsWrap.className = "jftd-pills";
    bar.appendChild(pillsWrap);

    var status = document.createElement("span");
    status.className = "jftd-status";
    bar.appendChild(status);

    var activeKey = detectProfileFromTags(initialTags);
    var activeProfile = getProfileByKey(activeKey);
    status.textContent = activeProfile.tag ? "Tag: " + activeProfile.tag : "Off";

    PROFILES.forEach(function (profile) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jftd-pill";
      btn.setAttribute("data-profile", profile.key);
      btn.title = profile.title;
      btn.textContent = profile.label;
      btn.addEventListener("click", function () {
        var ctx = getApiClient();
        if (!ctx) {
          status.textContent = "Not logged in";
          status.classList.add("is-error");
          return;
        }
        setBarDisabled(bar, true);
        status.classList.remove("is-error");
        status.textContent = "Saving...";

        Promise.resolve(ctx.api.getItem(ctx.userId, itemId))
          .then(function (fresh) {
            var existingTags = Array.isArray(fresh.Tags) ? fresh.Tags : [];
            var nextTags = existingTags.filter(function (t) {
              return !isTranscodeTag(t);
            });
            if (profile.tag) {
              nextTags.push(profile.tag);
            }
            fresh.Tags = nextTags;
            return saveUpdatedItem(ctx.api, itemId, fresh);
          })
          .then(function () {
            activeKey = profile.key;
            setActivePill(bar, activeKey);
            status.textContent = profile.tag
              ? "Saved (tag: " + profile.tag + ") - syncs within ~30s"
              : "Saved - auto-transcode off";
          })
          .catch(function (err) {
            status.classList.add("is-error");
            var detail = "";
            if (err && err.status) {
              detail = " (" + err.status + ")";
            } else if (err && err.message) {
              detail = " (" + err.message + ")";
            }
            status.textContent = "Save failed" + detail;
          })
          .then(function () {
            setBarDisabled(bar, false);
          });
      });
      pillsWrap.appendChild(btn);
    });

    setActivePill(bar, activeKey);
    return bar;
  }

  function findActiveDetailPage() {
    var pages = document.querySelectorAll("#itemDetailPage, .itemDetailPage");
    for (var i = 0; i < pages.length; i += 1) {
      if (!pages[i].classList.contains("hide")) {
        return pages[i];
      }
    }
    return null;
  }

  function insertDetailBar(pageEl, bar) {
    var section = pageEl.querySelector(".detailPagePrimaryContent .detailSection");
    if (section) {
      section.insertBefore(bar, section.firstChild);
      return;
    }
    var mainButtons = pageEl.querySelector(".mainDetailButtons");
    if (mainButtons && mainButtons.parentNode) {
      mainButtons.parentNode.insertBefore(bar, mainButtons.nextSibling);
    }
  }

  function syncDetailPage() {
    var pageEl = findActiveDetailPage();
    var itemId = getCurrentItemIdFromUrl();
    if (!pageEl || !itemId) {
      removeStaleDetailBars(null);
      lastCheckedPage = null;
      lastCheckedItemId = null;
      pendingItemId = null;
      return;
    }

    var existingBar = pageEl.querySelector("." + DETAIL_BAR_CLASS);
    if (existingBar && existingBar.getAttribute("data-item-id") === itemId) {
      removeStaleDetailBars(existingBar);
      return;
    }
    if (lastCheckedPage === pageEl && lastCheckedItemId === itemId) {
      removeStaleDetailBars(null);
      return;
    }
    if (pendingItemId === itemId) {
      return;
    }

    var ctx = getApiClient();
    if (!ctx) {
      return;
    }

    pendingItemId = itemId;
    Promise.resolve(ctx.api.getItem(ctx.userId, itemId))
      .then(function (item) {
        if (pendingItemId !== itemId) {
          return;
        }
        pendingItemId = null;
        if (getCurrentItemIdFromUrl() !== itemId) {
          return;
        }
        var currentPage = findActiveDetailPage();
        if (!currentPage) {
          return;
        }
        lastCheckedPage = currentPage;
        lastCheckedItemId = itemId;

        if (!item || item.Type !== "Series") {
          removeStaleDetailBars(null);
          return;
        }
        removeStaleDetailBars(null);
        var bar = buildDetailBar(itemId, item.Tags || []);
        insertDetailBar(currentPage, bar);
      })
      .catch(function () {
        if (pendingItemId === itemId) {
          pendingItemId = null;
        }
      });
  }

  function readEditorTags(listTagsEl) {
    var nodes = listTagsEl.querySelectorAll(".textValue");
    var tags = [];
    for (var i = 0; i < nodes.length; i += 1) {
      tags.push(nodes[i].textContent || "");
    }
    return tags;
  }

  function reindexEditorRemoveButtons(listTagsEl) {
    var buttons = listTagsEl.querySelectorAll(".btnRemoveFromEditorList");
    for (var i = 0; i < buttons.length; i += 1) {
      buttons[i].setAttribute("data-index", String(i));
    }
  }

  function createNativeTagListItem(tagText) {
    var row = document.createElement("div");
    row.className = "listItem";

    var icon = document.createElement("span");
    icon.className = "material-icons listItemIcon live_tv";
    icon.setAttribute("aria-hidden", "true");
    icon.style.backgroundColor = "#333";
    row.appendChild(icon);

    var body = document.createElement("div");
    body.className = "listItemBody";
    var textVal = document.createElement("div");
    textVal.className = "textValue";
    textVal.textContent = tagText;
    body.appendChild(textVal);
    row.appendChild(body);

    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("is", "paper-icon-button-light");
    btn.className = "btnRemoveFromEditorList autoSize";
    var delIcon = document.createElement("span");
    delIcon.className = "material-icons delete";
    delIcon.setAttribute("aria-hidden", "true");
    btn.appendChild(delIcon);
    row.appendChild(btn);

    return row;
  }

  function applyEditorTagProfile(listTagsEl, bar, profile) {
    var currentProfile = detectProfileFromTags(readEditorTags(listTagsEl));
    var items = listTagsEl.querySelectorAll(".listItem");
    for (var i = 0; i < items.length; i += 1) {
      var valEl = items[i].querySelector(".textValue");
      if (valEl && isTranscodeTag(valEl.textContent)) {
        items[i].parentNode.removeChild(items[i]);
      }
    }

    var shouldAdd = profile.tag !== null && currentProfile !== profile.key;
    if (shouldAdd) {
      listTagsEl.appendChild(createNativeTagListItem(profile.tag));
    }
    reindexEditorRemoveButtons(listTagsEl);

    setActivePill(bar, detectProfileFromTags(readEditorTags(listTagsEl)));
  }

  function buildEditorBar(listTagsEl) {
    var bar = document.createElement("div");
    bar.className = "jftd-bar " + EDITOR_BAR_CLASS;

    var label = document.createElement("span");
    label.className = "jftd-label";
    label.textContent = "Auto-Transcode tags:";
    bar.appendChild(label);

    var pillsWrap = document.createElement("div");
    pillsWrap.className = "jftd-pills";
    bar.appendChild(pillsWrap);

    var editorOrder = ["qsv", "anime", "4k", "off"];
    editorOrder.forEach(function (key) {
      var profile = getProfileByKey(key);
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "jftd-pill";
      btn.setAttribute("data-profile", profile.key);
      btn.title = profile.title;
      btn.textContent = profile.editorLabel;
      btn.addEventListener("click", function () {
        applyEditorTagProfile(listTagsEl, bar, profile);
      });
      pillsWrap.appendChild(btn);
    });

    setActivePill(bar, detectProfileFromTags(readEditorTags(listTagsEl)));
    return bar;
  }

  function syncTagEditors() {
    var tagLists = document.querySelectorAll("#listTags");
    for (var i = 0; i < tagLists.length; i += 1) {
      var listTagsEl = tagLists[i];
      var parent = listTagsEl.parentNode;
      if (!parent) {
        continue;
      }
      var existingEditor = parent.querySelector("." + EDITOR_BAR_CLASS);
      if (existingEditor) {
        setActivePill(existingEditor, detectProfileFromTags(readEditorTags(listTagsEl)));
        continue;
      }
      var bar = buildEditorBar(listTagsEl);
      parent.insertBefore(bar, listTagsEl);

      if (!editorTagObservers.has(listTagsEl) && typeof MutationObserver === "function") {
        (function (targetList, targetBar) {
          var obs = new MutationObserver(function () {
            setActivePill(targetBar, detectProfileFromTags(readEditorTags(targetList)));
          });
          obs.observe(targetList, { childList: true, subtree: true, characterData: true });
          editorTagObservers.set(targetList, obs);
        })(listTagsEl, bar);
      }
    }
  }

  function syncAll() {
    injectStyles();
    syncDetailPage();
    syncTagEditors();
  }

  function scheduleSync(delayMs) {
    if (syncTimer !== null) {
      clearTimeout(syncTimer);
    }
    syncTimer = setTimeout(function () {
      syncTimer = null;
      syncAll();
    }, typeof delayMs === "number" ? delayMs : 120);
  }

  window.addEventListener("hashchange", function () {
    lastCheckedItemId = null;
    scheduleSync(80);
  });

  document.addEventListener("viewshow", function () {
    lastCheckedItemId = null;
    scheduleSync(80);
  });

  function startObserver() {
    if (typeof MutationObserver !== "function" || !document.body) {
      return;
    }
    var observer = new MutationObserver(function () {
      scheduleSync(150);
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      startObserver();
      syncAll();
    });
  } else {
    startObserver();
    syncAll();
  }
})();
