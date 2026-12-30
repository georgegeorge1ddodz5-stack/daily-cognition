(function () {
  let DATA = window.DIGEST_DATA;
  const STORAGE_KEY = "daily_cognition_state_v1";

  function detectGitHubPagesRepo() {
    const host = window.location.hostname || "";
    const parts = (window.location.pathname || "").split("/").filter(Boolean);
    if (host.endsWith(".github.io") && parts.length >= 1) {
      const owner = host.replace(".github.io", "");
      return `${owner}/${parts[0]}`;
    }
    return "";
  }

  const defaultState = {
    activeTab: "v2g",
    activeSubtopic: "全部",
    bookmarkOnly: false,
    hideDisliked: false,
    maskVocab: false,
    revealedWords: {},
    feedback: {}, // itemId -> { type: 'like'|'dislike', reason?: string }
    bookmarks: {}, // itemId -> true
    starredRepos: {}, // repoFullName -> { starred: boolean, synced: boolean }
    prefWeights: {
      "厂区 V2G 方案": 82,
      "中美金融与纳指定投": 78,
      "全球格局大事": 66,
      "AI 前沿与工程": 64,
      "GitHub 开源精选": 75
    },
    mutedReasons: [],
    ghToken: "",
    ghUser: "",
    ghRepo: detectGitHubPagesRepo(),
    tabBatchIndex: {
      v2g: 0,
      finance: 0,
      ai: 0,
      github: 0
    }
  };

  const BATCH_SIZE = 2;

  let state = loadState();
  let openDislikePopoverId = null;
  let mobileMeMode = false;
  let deferredInstallPrompt = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(defaultState),
        ...parsed,
        prefWeights: {
          ...defaultState.prefWeights,
          ...(parsed.prefWeights || {})
        }
      };
    } catch {
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota issues
    }
  }

  // Toast helper
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }

  // Map card tab to preference dimension
  function tabToPrefKey(tab) {
    switch (tab) {
      case "v2g":
        return "厂区 V2G 方案";
      case "finance":
        return "中美金融与纳指定投";
      case "ai":
        return "AI 前沿与工程";
      case "github":
        return "GitHub 开源精选";
      default:
        return "全球格局大事";
    }
  }

  const DICT_CACHE_KEY = "daily_cognition_dict_cache_v1";

  // Built-in instant dictionary covering card vocabulary & common academic/finance/V2G words
  const LOCAL_DICT = {
    commercial: { pos: "adj.", ipa: "/kəˈmɜːʃl/", zh: "商业的，商用的" },
    fleet: { pos: "n.", ipa: "/fliːt/", zh: "车队，船队" },
    pilot: { pos: "n.", ipa: "/ˈpaɪlət/", zh: "试点项目，试验" },
    industrial: { pos: "adj.", ipa: "/ɪnˈdʌstriəl/", zh: "工业的，产业的" },
    campus: { pos: "n.", ipa: "/ˈkæmpəs/", zh: "园区，厂区，校园" },
    peak: { pos: "n./adj.", ipa: "/piːk/", zh: "峰值，高峰期的" },
    demand: { pos: "n.", ipa: "/dɪˈmɑːnd/", zh: "需求；（电力）需量" },
    charges: { pos: "n.", ipa: "/tʃɑːdʒɪz/", zh: "费用，收费；电荷" },
    evaluation: { pos: "n.", ipa: "/ɪˌvæljuˈeɪʃn/", zh: "评估，评价" },
    demonstrates: { pos: "v.", ipa: "/ˈdemənstreɪts/", zh: "证明，展示，演示" },
    coordinating: { pos: "v.", ipa: "/kəʊˈɔːdɪneɪtɪŋ/", zh: "协调，协同调度" },
    rooftop: { pos: "n./adj.", ipa: "/ˈruːftɒp/", zh: "屋顶（的）" },
    enables: { pos: "v.", ipa: "/ɪˈneɪblz/", zh: "使能够，赋能" },
    shave: { pos: "v.", ipa: "/ʃeɪv/", zh: "削减（负荷尖峰），削峰" },
    spikes: { pos: "n.", ipa: "/spaɪks/", zh: "尖峰，激增" },
    accelerating: { pos: "v.", ipa: "/əkˈseləreɪtɪŋ/", zh: "加速，加快" },
    enforcing: { pos: "v.", ipa: "/ɪnˈfɔːsɪŋ/", zh: "强制执行，实施" },
    thermal: { pos: "adj.", ipa: "/ˈθɜːml/", zh: "热的，热管理的" },
    availability: { pos: "n.", ipa: "/əˌveɪləˈbɪləti/", zh: "可用率，可用性" },
    scales: { pos: "v.", ipa: "/skeɪlz/", zh: "扩大规模，扩展" },
    balancing: { pos: "v./n.", ipa: "/ˈbælənsɪŋ/", zh: "平衡，电网调频" },
    flagship: { pos: "n./adj.", ipa: "/ˈflæɡʃɪp/", zh: "旗舰（的），标杆项目" },
    ecosystem: { pos: "n.", ipa: "/ˈiːkəʊsɪstəm/", zh: "生态系统" },
    expanded: { pos: "v.", ipa: "/ɪkˈspændɪd/", zh: "扩展，扩大" },
    buffer: { pos: "v./n.", ipa: "/ˈbʌfə/", zh: "缓冲，平抑（波动）" },
    distribution: { pos: "n.", ipa: "/ˌdɪstrɪˈbjuːʃn/", zh: "配电，分配，分布" },
    transformers: { pos: "n.", ipa: "/trænsˈfɔːməz/", zh: "变压器" },
    relying: { pos: "v.", ipa: "/rɪˈlaɪɪŋ/", zh: "依赖，依靠" },
    costly: { pos: "adj.", ipa: "/ˈkɒstli/", zh: "昂贵的，代价高的" },
    integrated: { pos: "v./adj.", ipa: "/ˈɪntɪɡreɪtɪd/", zh: "集成的，整合" },
    onboard: { pos: "adj.", ipa: "/ˈɒnbɔːd/", zh: "车载的，板载的" },
    inverters: { pos: "n.", ipa: "/ɪnˈvɜːtəz/", zh: "逆变器" },
    treasury: { pos: "n.", ipa: "/ˈtreʒəri/", zh: "国债，财政部" },
    yields: { pos: "n.", ipa: "/jiːldz/", zh: "收益率，产出" },
    equity: { pos: "n.", ipa: "/ˈekwəti/", zh: "股票，权益资产" },
    duration: { pos: "n.", ipa: "/djuˈreɪʃn/", zh: "久期（金融）；持续时间" },
    reacts: { pos: "v.", ipa: "/riˈækts/", zh: "做出反应" },
    sharply: { pos: "adv.", ipa: "/ˈʃɑːpli/", zh: "急剧地，敏锐地" },
    guidance: { pos: "n.", ipa: "/ˈɡaɪdns/", zh: "前瞻指引，指导" },
    minutes: { pos: "n.", ipa: "/ˈmɪnɪts/", zh: "会议纪要" },
    committee: { pos: "n.", ipa: "/kəˈmɪti/", zh: "委员会" },
    highlight: { pos: "v.", ipa: "/ˈhaɪlaɪt/", zh: "强调，突出" },
    caution: { pos: "n.", ipa: "/ˈkɔːʃn/", zh: "谨慎，警惕" },
    sticky: { pos: "adj.", ipa: "/ˈstɪki/", zh: "粘性的（指难以下降的通胀）" },
    inflation: { pos: "n.", ipa: "/ɪnˈfleɪʃn/", zh: "通货膨胀" },
    elevated: { pos: "adj.", ipa: "/ˈelɪveɪtɪd/", zh: "维持高位的，升高的" },
    fraction: { pos: "n.", ipa: "/ˈfrækʃn/", zh: "比例，一部分" },
    discount: { pos: "n./v.", ipa: "/ˈdɪskaʊnt/", zh: "贴现（率），折现；折扣" },
    compress: { pos: "v.", ipa: "/kəmˈpres/", zh: "压缩，压低" },
    valuation: { pos: "n.", ipa: "/ˌvæljuˈeɪʃn/", zh: "估值" },
    multiples: { pos: "n.", ipa: "/ˈmʌltɪplz/", zh: "估值倍数（如市盈率）" },
    accelerate: { pos: "v.", ipa: "/əkˈseləreɪt/", zh: "加速，提速" },
    amid: { pos: "prep.", ipa: "/əˈmɪd/", zh: "在……之中，在……背景下" },
    customs: { pos: "n.", ipa: "/ˈkʌstəmz/", zh: "海关" },
    indicate: { pos: "v.", ipa: "/ˈɪndɪkeɪt/", zh: "表明，显示" },
    shipments: { pos: "n.", ipa: "/ˈʃɪpmənts/", zh: "出货量，装运" },
    offsetting: { pos: "v.", ipa: "/ˈɒfsetɪŋ/", zh: "抵消，对冲" },
    tariff: { pos: "n.", ipa: "/ˈtærɪf/", zh: "关税" },
    headwinds: { pos: "n.", ipa: "/ˈhedwɪndz/", zh: "阻力，逆风因素" },
    domestic: { pos: "adj.", ipa: "/dəˈmestɪk/", zh: "国内的" },
    monetary: { pos: "adj.", ipa: "/ˈmʌnɪtri/", zh: "货币的" },
    easing: { pos: "n.", ipa: "/ˈiːzɪŋ/", zh: "（货币）宽松" },
    channel: { pos: "v.", ipa: "/ˈtʃænl/", zh: "引导，输送（资金）" },
    credit: { pos: "n.", ipa: "/ˈkredɪt/", zh: "信贷，信用" },
    modernization: { pos: "n.", ipa: "/ˌmɒdənaɪˈzeɪʃn/", zh: "现代化" },
    embeds: { pos: "v.", ipa: "/ɪmˈbedz/", zh: "嵌入，植入" },
    electrochemical: { pos: "adj.", ipa: "/ɪˌlektrəʊˈkemɪkl/", zh: "电化学的" },
    conservation: { pos: "n.", ipa: "/ˌkɒnsəˈveɪʃn/", zh: "守恒；保护" },
    equations: { pos: "n.", ipa: "/ɪˈkweɪʒnz/", zh: "方程，等式" },
    conventional: { pos: "adj.", ipa: "/kənˈvenʃənl/", zh: "传统的，常规的" },
    solvers: { pos: "n.", ipa: "/ˈsɒlvəz/", zh: "求解器" },
    preserving: { pos: "v.", ipa: "/prɪˈzɜːvɪŋ/", zh: "保持，保留" },
    accuracy: { pos: "n.", ipa: "/ˈækjərəsi/", zh: "精度，准确性" },
    optimization: { pos: "n.", ipa: "/ˌɒptɪmaɪˈzeɪʃn/", zh: "优化" },
    variable: { pos: "adj./n.", ipa: "/ˈveəriəbl/", zh: "波动的，可变的；变量" },
    renewables: { pos: "n.", ipa: "/rɪˈnjuːəblz/", zh: "可再生能源" },
    formulate: { pos: "v.", ipa: "/ˈfɔːmjuleɪt/", zh: "构建，制定（数学模型）" },
    constraints: { pos: "n.", ipa: "/kənˈstreɪnts/", zh: "约束条件，限制" },
    concise: { pos: "adj.", ipa: "/kənˈsaɪs/", zh: "简洁的，简明的" },
    backed: { pos: "v.", ipa: "/bækt/", zh: "由……支持/背书" },
    delivers: { pos: "v.", ipa: "/dɪˈlɪvəz/", zh: "交付，提供" },
    decouples: { pos: "v.", ipa: "/diːˈkʌplz/", zh: "解耦，分离" },
    strategies: { pos: "n.", ipa: "/ˈstrætədʒiz/", zh: "策略，方案" },
    unifies: { pos: "v.", ipa: "/ˈjuːnɪfaɪz/", zh: "统一，整合" },
    indicators: { pos: "n.", ipa: "/ˈɪndɪkeɪtəz/", zh: "指标" },
    fundamentals: { pos: "n.", ipa: "/ˌfʌndəˈmentlz/", zh: "基本面" },
    holdings: { pos: "n.", ipa: "/ˈhəʊldɪŋz/", zh: "持仓，持股" },
    backtest: { pos: "v.", ipa: "/ˈbæktest/", zh: "回测（历史数据验证策略）" },
    averaging: { pos: "n.", ipa: "/ˈævrɪdʒɪŋ/", zh: "平均法（定投即 dollar-cost averaging）" },
    correlations: { pos: "n.", ipa: "/ˌkɒrəˈleɪʃnz/", zh: "相关性" },
    institutional: { pos: "adj.", ipa: "/ˌɪnstɪˈtjuːʃənl/", zh: "机构的" },
    terminals: { pos: "n.", ipa: "/ˈtɜːmɪnlz/", zh: "终端（如彭博终端）" }
  };

  let dictCache = {};
  try {
    dictCache = JSON.parse(localStorage.getItem(DICT_CACHE_KEY) || "{}");
  } catch {
    dictCache = {};
  }

  function saveDictCache() {
    try {
      localStorage.setItem(DICT_CACHE_KEY, JSON.stringify(dictCache));
    } catch {
      // ignore
    }
  }

  // Merge all CET-6 words from DATA into fast lookup map
  function getCet6Map() {
    const map = {};
    (DATA.cet6Words || []).forEach((w) => {
      map[w.word.toLowerCase()] = { ...w, isCet6: true };
    });
    (DATA.items || []).forEach((item) => {
      (item.vocab || []).forEach((v) => {
        map[v.word.toLowerCase()] = {
          word: v.word,
          ipa: v.ipa,
          pos: v.pos,
          def: v.def,
          isCet6: true
        };
      });
    });
    return map;
  }

  let CET6_MAP = getCet6Map();

  async function syncPreferencesToGitHub(silent = false) {
    const repo = (state.ghRepo || detectGitHubPagesRepo()).trim();
    if (!state.ghToken || !repo) {
      if (!silent) showToast("请先在「GitHub 同步」里配置 Token 和仓库地址 (owner/repo)");
      return;
    }

    const likedTopics = [];
    const dislikedTopics = [];
    Object.entries(state.feedback).forEach(([id, fb]) => {
      const item = (DATA.items || []).find((i) => i.id === id);
      if (!item) return;
      if (fb.type === "like") likedTopics.push(item.subtopic);
      if (fb.type === "dislike") dislikedTopics.push(item.subtopic);
    });

    const payloadObj = {
      updatedAt: new Date().toISOString(),
      userProfile: {
        background: "机械研究生，新能源电池方向，主做厂区 V2G（车网互动）项目",
        englishGoal: "2027年6月英语六级（CET-6），需要真实语境精读与真六级核心词",
        financeGoal: "学习金融底层知识、中美经济走势与资产配置（目前每天定投 10 元纳斯达克），同时关注影响世界格局的重大事件"
      },
      prefWeights: state.prefWeights,
      mutedReasons: state.mutedReasons,
      likedTopics: [...new Set(likedTopics)],
      dislikedTopics: [...new Set(dislikedTopics)]
    };

    const apiUrl = `https://api.github.com/repos/${repo}/contents/data/preferences.json`;
    const headers = {
      Authorization: `Bearer ${state.ghToken}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json"
    };

    try {
      let sha = undefined;
      const getRes = await fetch(apiUrl, { headers });
      if (getRes.ok) {
        const existing = await getRes.json();
        sha = existing.sha;
      }

      const jsonStr = JSON.stringify(payloadObj, null, 2) + "\n";
      const base64Content = btoa(unescape(encodeURIComponent(jsonStr)));

      const putRes = await fetch(apiUrl, {
        method: "PUT",
        headers,
        body: JSON.stringify({
          message: "chore(prefs): sync user preference profile from web",
          content: base64Content,
          ...(sha ? { sha } : {})
        })
      });

      if (!putRes.ok) {
        const err = await putRes.json().catch(() => ({}));
        throw new Error(err.message || `HTTP ${putRes.status}`);
      }
      if (!silent) showToast("✓ 偏好画像已同步至仓库，明天 06:50 生效");
    } catch (err) {
      if (!silent) showToast(`偏好同步失败：${err.message}`);
    }
  }

  let prefSyncTimer = null;
  function schedulePrefSync() {
    if (!state.ghToken || !(state.ghRepo || detectGitHubPagesRepo())) return;
    clearTimeout(prefSyncTimer);
    prefSyncTimer = setTimeout(() => syncPreferencesToGitHub(true), 1200);
  }

  function makeClickableEnglish(text, vocabList) {
    const cet6Set = new Set((vocabList || []).map((v) => v.word.toLowerCase()));
    return text.replace(/\b([A-Za-z][A-Za-z'-]{1,})\b/g, (match) => {
      const lower = match.toLowerCase();
      const isCet6 =
        cet6Set.has(lower) ||
        Array.from(cet6Set).some((root) => lower.startsWith(root) && lower.length <= root.length + 3);
      const cls = isCet6 ? "lookup-word cet6-inline" : "lookup-word";
      return `<span class="${cls}" data-lookup="${match}">${match}</span>`;
    });
  }

  // Ensure popover element exists in DOM
  let activeLookupEl = null;
  function ensureWordPopover() {
    let pop = document.getElementById("wordPopover");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "wordPopover";
      pop.className = "word-popover";
      pop.innerHTML = `
        <div class="wp-header">
          <span class="wp-word" id="wpWord"></span>
          <div class="wp-actions">
            <button class="wp-speak-btn" id="wpSpeakBtn" type="button" title="朗读发音">🔊</button>
            <button class="wp-close-btn" id="wpCloseBtn" type="button" aria-label="关闭">×</button>
          </div>
        </div>
        <div class="wp-meta" id="wpMeta"></div>
        <div class="wp-meaning" id="wpMeaning"></div>
        <div class="wp-en-def" id="wpEnDef" style="display:none;"></div>
      `;
      document.body.appendChild(pop);

      document.getElementById("wpCloseBtn").addEventListener("click", closeWordPopover);
      document.getElementById("wpSpeakBtn").addEventListener("click", () => {
        const w = (document.getElementById("wpWord").textContent || "").trim();
        if (!w) return;
        speakWord(w);
      });
    }
    return pop;
  }

  let currentAudio = null;
  function speakWord(word) {
    const speakBtn = document.getElementById("wpSpeakBtn");
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch {}
    }

    const fallbackSpeak = () => {
      if (window.AndroidTTS && typeof window.AndroidTTS.speak === "function") {
        window.AndroidTTS.speak(word);
        return;
      }
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(word);
        utter.lang = "en-US";
        utter.rate = 0.95;
        window.speechSynthesis.speak(utter);
      } else {
        showToast("当前设备暂不支持语音播放");
      }
    };

    // Play real US English MP3 audio (works reliably inside Android WebView & all mobile browsers)
    try {
      const audioUrl = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(word)}&type=2`;
      const audio = new Audio(audioUrl);
      currentAudio = audio;
      if (speakBtn) speakBtn.textContent = "🔈";
      audio.onended = () => {
        if (speakBtn) speakBtn.textContent = "🔊";
      };
      audio.onerror = () => {
        if (speakBtn) speakBtn.textContent = "🔊";
        fallbackSpeak();
      };
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          if (speakBtn) speakBtn.textContent = "🔊";
          fallbackSpeak();
        });
      }
    } catch {
      if (speakBtn) speakBtn.textContent = "🔊";
      fallbackSpeak();
    }
  }

  function closeWordPopover() {
    const pop = document.getElementById("wordPopover");
    if (pop) pop.classList.remove("open");
    if (activeLookupEl) {
      activeLookupEl.classList.remove("active-lookup");
      activeLookupEl = null;
    }
  }

  function positionPopover(pop, targetEl) {
    const rect = targetEl.getBoundingClientRect();
    const popW = 280;
    const popH = 148;
    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(12, Math.min(window.innerWidth - popW - 12, left));

    let top = rect.top - popH - 10;
    if (top < 12) {
      top = rect.bottom + 10;
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }

  function renderPopoverContent({ word, ipa, pos, zh, enDef, isCet6, loading }) {
    document.getElementById("wpWord").textContent = word;
    const metaEl = document.getElementById("wpMeta");
    metaEl.innerHTML = `
      ${ipa ? `<span>${ipa}</span>` : ""}
      ${pos ? `<span>${pos}</span>` : ""}
      ${isCet6 ? `<span class="wp-cet6-badge">CET-6 核心词</span>` : ""}
    `;
    const meaningEl = document.getElementById("wpMeaning");
    meaningEl.textContent = loading ? "正在查词..." : zh || "暂无中文释义";

    const enDefEl = document.getElementById("wpEnDef");
    if (enDef) {
      enDefEl.style.display = "block";
      enDefEl.textContent = enDef;
    } else {
      enDefEl.style.display = "none";
      enDefEl.textContent = "";
    }
  }

  async function lookupWord(rawWord, targetEl) {
    const word = rawWord.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
    if (!word) return;
    const lower = word.toLowerCase();

    const pop = ensureWordPopover();
    if (activeLookupEl) activeLookupEl.classList.remove("active-lookup");
    activeLookupEl = targetEl;
    activeLookupEl.classList.add("active-lookup");

    pop.classList.add("open");
    positionPopover(pop, targetEl);

    // 1. Check CET-6 built-in map (exact or stem)
    const cet6Hit =
      CET6_MAP[lower] ||
      Object.values(CET6_MAP).find(
        (v) => lower.startsWith(v.word.toLowerCase()) && lower.length <= v.word.length + 3
      );
    if (cet6Hit) {
      renderPopoverContent({
        word,
        ipa: cet6Hit.ipa,
        pos: cet6Hit.pos,
        zh: cet6Hit.def,
        isCet6: true
      });
      return;
    }

    // 2. Check local instant dictionary
    const localHit = LOCAL_DICT[lower] || LOCAL_DICT[lower.replace(/(s|es|ed|ing)$/, "")];
    if (localHit) {
      renderPopoverContent({
        word,
        ipa: localHit.ipa,
        pos: localHit.pos,
        zh: localHit.zh,
        isCet6: false
      });
      return;
    }

    // 3. Check localStorage cache
    if (dictCache[lower]) {
      renderPopoverContent({ word, ...dictCache[lower], isCet6: false });
      return;
    }

    // 4. Online free lookup fallback (MyMemory ZH + Free Dictionary API IPA/EN)
    renderPopoverContent({ word, loading: true });
    try {
      const [zhRes, enRes] = await Promise.allSettled([
        fetch(
          `https://api.mymemory.translated.net/get?q=${encodeURIComponent(word)}&langpair=en|zh-CN`
        ).then((r) => r.json()),
        fetch(
          `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(lower)}`
        ).then((r) => (r.ok ? r.json() : null))
      ]);

      let zh = "";
      if (zhRes.status === "fulfilled" && zhRes.value?.responseData?.translatedText) {
        zh = zhRes.value.responseData.translatedText;
      }

      let ipa = "";
      let pos = "";
      let enDef = "";
      if (enRes.status === "fulfilled" && Array.isArray(enRes.value) && enRes.value[0]) {
        const entry = enRes.value[0];
        ipa = entry.phonetic || (entry.phonetics?.find((p) => p.text)?.text || "");
        const firstMeaning = entry.meanings?.[0];
        if (firstMeaning) {
          pos = firstMeaning.partOfSpeech ? `${firstMeaning.partOfSpeech}.` : "";
          enDef = firstMeaning.definitions?.[0]?.definition || "";
        }
      }

      const result = { ipa, pos, zh: zh || "未找到中文释义，可查看下方英文解释", enDef };
      dictCache[lower] = result;
      saveDictCache();
      if (activeLookupEl === targetEl) {
        renderPopoverContent({ word, ...result, isCet6: false });
        positionPopover(pop, targetEl);
      }
    } catch {
      if (activeLookupEl === targetEl) {
        renderPopoverContent({
          word,
          zh: "离线状态或网络受限，暂无法在线查词"
        });
      }
    }
  }

  function calcDaysUntilExam() {
    const now = new Date("2026-12-28T00:00:00+08:00");
    const target = new Date(DATA.cet6ExamDate + "T00:00:00+08:00");
    const diff = Math.max(0, Math.ceil((target - now) / (1000 * 60 * 60 * 24)));
    return diff;
  }

  // =========================================
  // GitHub Real Star Sync via REST API
  // =========================================
  async function syncGitHubStar(repoFullName, shouldStar, btnEl) {
    if (!state.ghToken) {
      // Save locally & invite user to connect GitHub PAT
      state.starredRepos[repoFullName] = { starred: shouldStar, synced: false };
      saveState();
      renderFeed();
      renderSidebar();
      showToast(
        shouldStar
          ? `已本地星标 ${repoFullName}，配置 GitHub Token 后即可自动同步`
          : `已取消本地星标 ${repoFullName}`
      );
      if (shouldStar) {
        openGhModal();
      }
      return;
    }

    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = shouldStar ? "同步中..." : "取消中...";
    }

    try {
      const res = await fetch(`https://api.github.com/user/starred/${repoFullName}`, {
        method: shouldStar ? "PUT" : "DELETE",
        headers: {
          Authorization: `Bearer ${state.ghToken}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28"
        }
      });

      if (res.status === 204 || res.ok) {
        state.starredRepos[repoFullName] = { starred: shouldStar, synced: true };
        saveState();
        showToast(
          shouldStar
            ? `★ 已自动同步 Star 到 GitHub (@${state.ghUser || "你的账号"})`
            : `已从 GitHub 取消 Star：${repoFullName}`
        );
      } else {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.message || `HTTP ${res.status}`);
      }
    } catch (err) {
      showToast(`GitHub 同步失败：${err.message}`);
    } finally {
      renderFeed();
      renderSidebar();
    }
  }

  async function verifyAndSaveGhToken() {
    const input = document.getElementById("ghTokenInput");
    const banner = document.getElementById("ghStatusBanner");
    const saveBtn = document.getElementById("saveGhTokenBtn");
    const token = input.value.trim();

    if (!token) {
      banner.className = "gh-status-banner error";
      banner.textContent = "请先粘贴 GitHub Personal Access Token。";
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = "验证中...";

    try {
      const res = await fetch("https://api.github.com/user", {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json"
        }
      });

      if (!res.ok) {
        throw new Error(`令牌无效或权限不足 (HTTP ${res.status})`);
      }

      const user = await res.json();
      const repoInput = document.getElementById("ghRepoInput");
      state.ghToken = token;
      state.ghUser = user.login;
      if (repoInput && repoInput.value.trim()) {
        state.ghRepo = repoInput.value.trim();
      } else if (!state.ghRepo) {
        state.ghRepo = detectGitHubPagesRepo();
      }
      saveState();

      banner.className = "gh-status-banner success";
      banner.textContent = `连接成功！已绑定 GitHub 账号 @${user.login}。`;

      // Automatically push any locally-starred unsynced repos
      const unsynced = Object.entries(state.starredRepos).filter(
        ([, val]) => val.starred && !val.synced
      );
      for (const [repo] of unsynced) {
        await syncGitHubStar(repo, true, null);
      }

      renderSidebar();
      renderNavStatus();
      renderFeed();
      setTimeout(() => closeGhModal(), 900);
    } catch (err) {
      banner.className = "gh-status-banner error";
      banner.textContent = `连接失败：${err.message}`;
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "验证并保存";
    }
  }

  // =========================================
  // Rendering Functions
  // =========================================
  function renderTabs() {
    const container = document.getElementById("primaryTabs");
    container.innerHTML = DATA.tabs
      .map((t) => {
        const count = DATA.items.filter((i) => i.tab === t.id).length;
        const active = !state.bookmarkOnly && state.activeTab === t.id ? "active" : "";
        return `
          <button class="tab-btn ${active}" data-tab="${t.id}" type="button">
            <span>${t.label}</span>
            <span class="tab-count">${count}</span>
          </button>
        `;
      })
      .join("");

    container.querySelectorAll(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.bookmarkOnly = false;
        state.activeTab = btn.dataset.tab;
        state.activeSubtopic = "全部";
        openDislikePopoverId = null;
        saveState();
        renderAll();
      });
    });
  }

  function getFeedbackKey(itemId) {
    return `${DATA.date || "static"}::${itemId}`;
  }

  function renderNavStatus() {
    const bmCount = Object.values(state.bookmarks).filter(Boolean).length;
    document.getElementById("bookmarkCountBadge").textContent = bmCount;

    const bmBtn = document.getElementById("bookmarkFilterBtn");
    bmBtn.classList.toggle("active", state.bookmarkOnly);

    const dot = document.getElementById("ghStatusDot");
    const label = document.getElementById("ghNavLabel");
    if (state.ghToken && state.ghUser) {
      dot.classList.add("connected");
      label.textContent = window.innerWidth <= 520 ? "已同步" : `@${state.ghUser}`;
    } else {
      dot.classList.remove("connected");
      label.textContent = "GitHub 同步";
    }
  }

  function renderHero() {
    document.getElementById("heroDateEn").textContent =
      `${DATA.dateLabelEn} · ${DATA.dateLabelZh}`;
    document.getElementById("heroUpdatedAt").textContent =
      `权威免费源 · 已更新 ${DATA.updatedAt}`;

    if (state.bookmarkOnly) {
      document.getElementById("heroTitle").textContent = "Saved Insights · 我的收藏夹";
      document.getElementById("heroSubtitle").textContent =
        "沉淀你收藏的 V2G 全球方案、中美金融框架与 GitHub 开源项目，随时复盘。";
      return;
    }

    const tabObj = DATA.tabs.find((t) => t.id === state.activeTab) || DATA.tabs[0];
    document.getElementById("heroTitle").textContent = tabObj.enTitle;
    document.getElementById("heroSubtitle").textContent = tabObj.desc;
  }

  function renderSubtopicFilters() {
    const container = document.getElementById("subtopicFilters");
    const itemsInScope = state.bookmarkOnly
      ? DATA.items.filter((i) => state.bookmarks[i.id])
      : DATA.items.filter((i) => i.tab === state.activeTab);

    const subtopics = ["全部", ...new Set(itemsInScope.map((i) => i.subtopic))];
    if (!subtopics.includes(state.activeSubtopic)) {
      state.activeSubtopic = "全部";
    }

    container.innerHTML = subtopics
      .map(
        (st) => `
          <button class="filter-pill ${state.activeSubtopic === st ? "active" : ""}" data-subtopic="${st}" type="button">
            ${st}
          </button>
        `
      )
      .join("");

    container.querySelectorAll(".filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.activeSubtopic = btn.dataset.subtopic;
        saveState();
        renderSubtopicFilters();
        renderFeed();
      });
    });

    const hideBtn = document.getElementById("hideDislikedBtn");
    hideBtn.classList.toggle("active", state.hideDisliked);
  }

  function renderFeed() {
    const container = document.getElementById("feedList");
    let list = state.bookmarkOnly
      ? DATA.items.filter((i) => state.bookmarks[i.id])
      : DATA.items.filter((i) => i.tab === state.activeTab);

    if (state.activeSubtopic !== "全部") {
      list = list.filter((i) => i.subtopic === state.activeSubtopic);
    }

    if (state.hideDisliked) {
      list = list.filter((i) => state.feedback[getFeedbackKey(i.id)]?.type !== "dislike");
    }

    if (!list.length) {
      container.innerHTML = `
        <div class="empty-state">
          ${
            state.bookmarkOnly
              ? "收藏夹还是空的，去各个板块点击「收藏」把有价值的方案存下来吧。"
              : "当前筛选条件下没有内容。"
          }
        </div>
      `;
      updateTabRefreshControls(0, 0, 1);
      return;
    }

    // Per-tab independent batching (2 items per batch) when not in bookmark view
    let displayList = list;
    let totalBatches = 1;
    let currentBatch = 0;
    if (!state.bookmarkOnly && state.activeSubtopic === "全部" && list.length > BATCH_SIZE) {
      totalBatches = Math.ceil(list.length / BATCH_SIZE);
      if (!state.tabBatchIndex) state.tabBatchIndex = { v2g: 0, finance: 0, ai: 0, github: 0 };
      currentBatch = (state.tabBatchIndex[state.activeTab] || 0) % totalBatches;
      const start = currentBatch * BATCH_SIZE;
      displayList = list.slice(start, start + BATCH_SIZE);
    }
    updateTabRefreshControls(list.length, currentBatch, totalBatches);

    container.innerHTML = displayList
      .map((item) => {
        const fb = state.feedback[getFeedbackKey(item.id)];
        const isLiked = fb?.type === "like";
        const isDisliked = fb?.type === "dislike";
        const isBookmarked = !!state.bookmarks[item.id];
        const showPopover = openDislikePopoverId === item.id;

        const repoState = item.repoFullName ? state.starredRepos[item.repoFullName] : null;
        const isStarred = !!repoState?.starred;
        const isSynced = !!repoState?.synced;

        const titleEnHtml = makeClickableEnglish(item.titleEn, item.vocab);
        const summaryEnHtml = makeClickableEnglish(item.summaryEn, item.vocab);

        return `
          <article class="digest-card ${isDisliked ? "is-disliked" : ""}" data-id="${item.id}">
            <div class="card-top-row">
              <div class="card-badges">
                <span class="domain-chip ${item.tab}">${item.subtopic}</span>
                <span class="source-chip">
                  <span class="source-verified">●</span>
                  <span>${item.sourceName} · ${item.sourceTier}</span>
                </span>
              </div>
              <span class="card-date">${item.date}</span>
            </div>

            <h2 class="card-title-en">${titleEnHtml}</h2>
            <p class="card-title-zh">${item.titleZh}</p>

            <p class="card-summary-en">${summaryEnHtml}</p>
            <p class="card-summary-zh">${item.summaryZh}</p>

            ${
              item.repoFullName
                ? `
              <div class="repo-meta-bar">
                <div class="repo-stats">
                  <span class="repo-name-code">${item.repoFullName}</span>
                  <span>● ${item.repoLang}</span>
                  <span>★ ${item.repoStars}</span>
                </div>
                <button
                  class="gh-star-btn ${isStarred ? "starred" : ""}"
                  data-action="gh-star"
                  data-repo="${item.repoFullName}"
                  type="button"
                >
                  <span>${isStarred ? "★" : "☆"}</span>
                  <span>${
                    isStarred
                      ? isSynced
                        ? "已同步至 GitHub"
                        : "已本地星标"
                      : "Star 并同步 GitHub"
                  }</span>
                </button>
              </div>
            `
                : ""
            }

            <div class="insight-box">
              <div class="insight-header">
                <span class="insight-label">✦ 认知拆解 · 为什么值得看</span>
              </div>
              <div class="insight-grid">
                ${item.insights
                  .map(
                    (ins) => `
                  <div class="insight-item">
                    <strong>${ins.label}</strong>
                    <span>${ins.text}</span>
                  </div>
                `
                  )
                  .join("")}
              </div>
            </div>

            <div class="card-vocab-strip">
              ${item.vocab
                .map(
                  (v) => `
                <span class="vocab-chip">
                  <span class="v-word">${v.word}</span>
                  <span class="v-ipa">${v.ipa}</span>
                  <span class="v-def">${v.pos} ${v.def}</span>
                </span>
              `
                )
                .join("")}
            </div>

            <div class="card-footer">
              <div class="feedback-group">
                <button class="action-btn ${isLiked ? "liked" : ""}" data-action="like" data-id="${item.id}" type="button">
                  <span>👍</span>
                  <span>${isLiked ? "已标记感兴趣" : "感兴趣"}</span>
                </button>
                <button class="action-btn ${isDisliked ? "disliked" : ""}" data-action="dislike" data-id="${item.id}" type="button">
                  <span>👎</span>
                  <span>${isDisliked ? (fb.reason ? `不感兴趣 · ${fb.reason}` : "不感兴趣") : "不感兴趣"}</span>
                </button>
                <button class="action-btn ${isBookmarked ? "bookmarked" : ""}" data-action="bookmark" data-id="${item.id}" type="button">
                  <span>${isBookmarked ? "★" : "☆"}</span>
                  <span>${isBookmarked ? "已收藏" : "收藏"}</span>
                </button>
              </div>
              <a class="read-link" href="${item.url}" target="_blank" rel="noopener noreferrer">
                阅读权威原文 ↗
              </a>
            </div>

            ${
              showPopover
                ? `
              <div class="dislike-popover">
                <span class="dislike-popover-label">告诉系统哪里不合胃口（可一键快选）：</span>
                <div class="reason-pills">
                  ${DATA.dislikeReasons
                    .map(
                      (r) => `
                    <button
                      class="reason-pill ${fb?.reason === r ? "selected" : ""}"
                      data-action="dislike-reason"
                      data-id="${item.id}"
                      data-reason="${r}"
                      type="button"
                    >${r}</button>
                  `
                    )
                    .join("")}
                </div>
              </div>
            `
                : ""
            }
          </article>
        `;
      })
      .join("");

    // Bind card events
    container.querySelectorAll("[data-action='like']").forEach((btn) => {
      btn.addEventListener("click", () => handleFeedback(btn.dataset.id, "like"));
    });

    container.querySelectorAll("[data-action='dislike']").forEach((btn) => {
      btn.addEventListener("click", () => handleFeedback(btn.dataset.id, "dislike"));
    });

    container.querySelectorAll("[data-action='dislike-reason']").forEach((btn) => {
      btn.addEventListener("click", () =>
        handleDislikeReason(btn.dataset.id, btn.dataset.reason)
      );
    });

    container.querySelectorAll("[data-action='bookmark']").forEach((btn) => {
      btn.addEventListener("click", () => handleBookmark(btn.dataset.id));
    });

    container.querySelectorAll("[data-action='gh-star']").forEach((btn) => {
      btn.addEventListener("click", () => {
        const repo = btn.dataset.repo;
        const currentlyStarred = !!state.starredRepos[repo]?.starred;
        syncGitHubStar(repo, !currentlyStarred, btn);
      });
    });
  }

  function updateTabRefreshControls(totalItems, currentBatch, totalBatches) {
    const topBtn = document.getElementById("refreshTabBtn");
    const footerWrap = document.getElementById("tabRefreshFooter");
    if (state.bookmarkOnly) {
      if (topBtn) topBtn.style.display = "none";
      if (footerWrap) footerWrap.style.display = "none";
      return;
    }
    if (topBtn) {
      topBtn.style.display = "inline-flex";
      topBtn.textContent =
        totalBatches > 1
          ? `↻ 换一批 (${currentBatch + 1}/${totalBatches})`
          : "↻ 刷新本板块";
    }
    if (footerWrap) {
      footerWrap.style.display = "flex";
      const tabLabel = (DATA.tabs.find((t) => t.id === state.activeTab) || {}).label || "当前板块";
      footerWrap.innerHTML = `
        ${
          totalBatches > 1
            ? `<button class="refresh-tab-btn" id="footerNextBatchBtn" type="button">↻ 不满意？换下一批「${tabLabel}」(${currentBatch + 1}/${totalBatches})</button>`
            : ""
        }
        <button class="action-btn" id="cloudRefreshTabBtn" type="button">☁ 云端重抓「${tabLabel}」新内容</button>
      `;
      const nextBtn = document.getElementById("footerNextBatchBtn");
      if (nextBtn) nextBtn.addEventListener("click", handleRefreshCurrentTab);
      const cloudBtn = document.getElementById("cloudRefreshTabBtn");
      if (cloudBtn) cloudBtn.addEventListener("click", () => triggerCloudTabRefresh(cloudBtn));
    }
  }

  function handleRefreshCurrentTab() {
    if (state.bookmarkOnly) return;
    const tabId = state.activeTab;
    const tabItems = DATA.items.filter((i) => i.tab === tabId);
    const totalBatches = Math.max(1, Math.ceil(tabItems.length / BATCH_SIZE));

    if (totalBatches <= 1) {
      const cloudBtn = document.getElementById("cloudRefreshTabBtn");
      triggerCloudTabRefresh(cloudBtn);
      return;
    }

    if (!state.tabBatchIndex) state.tabBatchIndex = { v2g: 0, finance: 0, ai: 0, github: 0 };
    state.activeSubtopic = "全部";
    state.tabBatchIndex[tabId] = ((state.tabBatchIndex[tabId] || 0) + 1) % totalBatches;
    saveState();
    renderSubtopicFilters();
    renderFeed();
    window.scrollTo({ top: 0, behavior: "smooth" });
    const tabLabel = (DATA.tabs.find((t) => t.id === tabId) || {}).label || "本板块";
    showToast(`已为「${tabLabel}」换一批新内容 (${state.tabBatchIndex[tabId] + 1}/${totalBatches})`);
  }

  async function triggerCloudTabRefresh(btnEl) {
    const repo = (state.ghRepo || detectGitHubPagesRepo()).trim();
    const tabId = state.activeTab;
    const tabLabel = (DATA.tabs.find((t) => t.id === tabId) || {}).label || tabId;

    if (!state.ghToken || !repo) {
      showToast("请先在右上角「GitHub 同步」填入 Token，即可云端重抓单板块");
      openGhModal();
      return;
    }

    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = `☁ 正在触发云端抓取「${tabLabel}」...`;
    }

    try {
      const res = await fetch(
        `https://api.github.com/repos/${repo}/actions/workflows/daily-digest.yml/dispatches`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${state.ghToken}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            ref: "main",
            inputs: { target_tab: tabId }
          })
        }
      );

      if (res.status === 204 || res.ok) {
        showToast(`已触发云端只重抓「${tabLabel}」，约 40 秒后刷新即可看到全新内容！`);
      } else {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || `HTTP ${res.status}（需 Token 含 workflow 权限）`);
      }
    } catch (err) {
      showToast(`云端重抓失败：${err.message}`);
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = `☁ 云端重抓「${tabLabel}」新内容`;
      }
    }
  }

  function handleFeedback(itemId, type) {
    const item = DATA.items.find((i) => i.id === itemId);
    if (!item) return;

    const prefKey = tabToPrefKey(item.tab);
    const fbKey = getFeedbackKey(itemId);
    const prev = state.feedback[fbKey]?.type;

    if (prev === type) {
      delete state.feedback[fbKey];
      openDislikePopoverId = null;
      showToast("已撤销反馈");
    } else {
      state.feedback[fbKey] = { type };
      if (type === "like") {
        state.prefWeights[prefKey] = Math.min(100, (state.prefWeights[prefKey] || 60) + 6);
        openDislikePopoverId = null;
        showToast(`已标记感兴趣，明天将提升「${prefKey}」推荐权重`);
      } else {
        state.prefWeights[prefKey] = Math.max(10, (state.prefWeights[prefKey] || 60) - 6);
        openDislikePopoverId = itemId;
      }
    }

    saveState();
    schedulePrefSync();
    renderFeed();
    renderSidebar();
  }

  function handleDislikeReason(itemId, reason) {
    state.feedback[getFeedbackKey(itemId)] = { type: "dislike", reason };
    if (!state.mutedReasons.includes(reason)) {
      state.mutedReasons.push(reason);
    }
    openDislikePopoverId = null;
    saveState();
    schedulePrefSync();
    showToast(`已记录降权原因「${reason}」，后续推送将自动避开`);
    renderFeed();
    renderSidebar();
  }

  function handleBookmark(itemId) {
    state.bookmarks[itemId] = !state.bookmarks[itemId];
    if (!state.bookmarks[itemId]) delete state.bookmarks[itemId];
    saveState();
    showToast(state.bookmarks[itemId] ? "已加入收藏夹" : "已从收藏夹移除");
    renderNavStatus();
    renderFeed();
  }

  function renderVocabSection() {
    const grid = document.getElementById("vocabGrid");
    const toggleBtn = document.getElementById("toggleMaskBtn");
    toggleBtn.classList.toggle("active", state.maskVocab);
    toggleBtn.textContent = state.maskVocab ? "显示全部释义" : "遮住释义自测";

    grid.innerHTML = DATA.cet6Words
      .map((w) => {
        const isMasked = state.maskVocab && !state.revealedWords[w.word];
        return `
          <div class="vocab-card ${isMasked ? "masked" : ""}" data-word="${w.word}">
            <div class="vocab-card-top">
              <span class="vocab-card-word">${w.word}</span>
              <span class="vocab-card-pos">${w.pos} · ${w.from}</span>
            </div>
            <div class="vocab-card-ipa">${w.ipa}</div>
            <div class="vocab-card-def">${w.def}</div>
            ${
              state.maskVocab
                ? `<div class="vocab-card-hint">${isMasked ? "轻点卡片查看释义" : "已核对 ✓"}</div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    grid.querySelectorAll(".vocab-card").forEach((card) => {
      card.addEventListener("click", () => {
        if (!state.maskVocab) return;
        const word = card.dataset.word;
        state.revealedWords[word] = !state.revealedWords[word];
        renderVocabSection();
      });
    });
  }

  function renderSidebar() {
    document.getElementById("cet6DaysNum").textContent = calcDaysUntilExam();

    const todayPrefix = `${DATA.date || "static"}::`;
    const interactedCount = Object.keys(state.feedback).filter((k) =>
      k.startsWith(todayPrefix)
    ).length;
    const totalCount = DATA.items.length;
    const pct = Math.min(100, Math.round((interactedCount / totalCount) * 100));
    document.getElementById("readProgressFill").style.width = `${pct}%`;
    document.getElementById("readProgressNote").textContent =
      `今日已反馈 ${interactedCount} / ${totalCount} 条内容 · 持续标注会让每天的推送更精准。`;

    const prefList = document.getElementById("prefList");
    prefList.innerHTML = Object.entries(state.prefWeights)
      .sort((a, b) => b[1] - a[1])
      .map(
        ([name, score]) => `
        <div>
          <div class="pref-row-top">
            <span class="pref-name">${name}</span>
            <span class="pref-score">${score}%</span>
          </div>
          <div class="pref-bar-track">
            <div class="pref-bar-fill" style="width: ${score}%;"></div>
          </div>
        </div>
      `
      )
      .join("");

    const mutedContainer = document.getElementById("mutedReasonsContainer");
    const mutedWrap = document.getElementById("mutedTagsWrap");
    if (state.mutedReasons.length) {
      mutedContainer.style.display = "block";
      mutedWrap.innerHTML = state.mutedReasons
        .map(
          (r) => `
          <span class="muted-tag">
            <span>${r}</span>
            <button data-remove-reason="${r}" type="button" aria-label="移除">×</button>
          </span>
        `
        )
        .join("");

      mutedWrap.querySelectorAll("[data-remove-reason]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.mutedReasons = state.mutedReasons.filter(
            (x) => x !== btn.dataset.removeReason
          );
          saveState();
          renderSidebar();
        });
      });
    } else {
      mutedContainer.style.display = "none";
    }

    const ghDesc = document.getElementById("ghSidebarDesc");
    const syncedCount = Object.values(state.starredRepos).filter(
      (r) => r.starred && r.synced
    ).length;
    if (state.ghToken && state.ghUser) {
      ghDesc.innerHTML = `已连接 <strong>@${state.ghUser}</strong> · 本原型已同步 <strong>${syncedCount}</strong> 个仓库星标。在「GitHub 精选」点击 Star 会实时同步到你的 GitHub。`;
    } else {
      ghDesc.textContent =
        "未连接 GitHub 账号。配置个人访问令牌（仅需 Starring 权限）后，在「GitHub 精选」点击星标将自动同步到你的 GitHub Stars。";
    }

    // DeepSeek API Balance & Low-Balance (<= ¥1.00) Alert
    const api = DATA.apiUsage;
    const bannerWrap = document.getElementById("lowBalanceBanner");
    const bannerText = document.getElementById("lowBalanceText");
    const balNumEl = document.getElementById("apiBalanceNum");
    const balMetaEl = document.getElementById("apiUsageMeta");

    if (api && typeof api.balance === "number") {
      const symbol = api.currency === "USD" ? "$" : "¥";
      const threshold = api.lowBalanceThreshold ?? 1.0;
      const isLow = api.isLowBalance || api.balance <= threshold || !api.isAvailable;

      if (balNumEl) {
        balNumEl.textContent = `${symbol}${api.balance.toFixed(2)}`;
        balNumEl.classList.toggle("low", isLow);
      }
      if (balMetaEl) {
        const tokText = api.lastRunTokens
          ? `上次更新消耗 ${api.lastRunTokens.toLocaleString()} tokens`
          : "每日自动更新自动统计";
        balMetaEl.textContent = isLow
          ? `⚠️ 余额已低于 ${symbol}${threshold.toFixed(2)}，请及时充值以免影响明日 06:50 自动更新（${tokText}）。`
          : `${tokText} · 低于 ${symbol}${threshold.toFixed(2)} 时会自动弹窗提醒充值（查于 ${api.checkedAt || DATA.updatedAt}）。`;
      }
      if (bannerWrap && bannerText) {
        bannerWrap.classList.toggle("visible", isLow);
        if (isLow) {
          bannerText.textContent = `⚠️ DeepSeek API 余额仅剩 ${symbol}${api.balance.toFixed(2)}（≤ ${symbol}${threshold.toFixed(2)}），请及时充值以免影响明日 06:50 自动更新`;
        }
      }
    } else {
      if (balNumEl) balNumEl.textContent = "待首次同步";
      if (balMetaEl) {
        balMetaEl.textContent =
          "下次云端 06:50 自动更新后将显示实时 DeepSeek 余额与 Token 用量，余额 ≤ ¥1.00 时顶部自动提醒充值。";
      }
      if (bannerWrap) bannerWrap.classList.remove("visible");
    }
  }

  // Modal helpers
  function openGhModal() {
    document.getElementById("ghTokenInput").value = state.ghToken || "";
    const repoInput = document.getElementById("ghRepoInput");
    if (repoInput) {
      repoInput.value = state.ghRepo || detectGitHubPagesRepo() || "";
    }
    const banner = document.getElementById("ghStatusBanner");
    if (state.ghToken && state.ghUser) {
      banner.className = "gh-status-banner success";
      banner.textContent = `当前已连接 GitHub 账号 @${state.ghUser}`;
    } else {
      banner.className = "gh-status-banner";
      banner.textContent = "";
    }
    document.getElementById("ghModalBackdrop").classList.add("open");
  }

  function closeGhModal() {
    document.getElementById("ghModalBackdrop").classList.remove("open");
  }

  function renderMobileTabBar() {
    const bar = document.getElementById("mobileTabBar");
    if (!bar) return;
    document.body.classList.toggle("mobile-me-mode", mobileMeMode);
    bar.querySelectorAll(".mobile-tab-item").forEach((btn) => {
      const target = btn.dataset.mobileTab;
      const isActive =
        (target === "me" && mobileMeMode) ||
        (!mobileMeMode && !state.bookmarkOnly && target === state.activeTab);
      btn.classList.toggle("active", isActive);
    });
  }

  function renderAll() {
    renderTabs();
    renderNavStatus();
    renderHero();
    renderSubtopicFilters();
    renderFeed();
    renderVocabSection();
    renderSidebar();
    renderMobileTabBar();
  }

  // Global event listeners
  const mobileBar = document.getElementById("mobileTabBar");
  if (mobileBar) {
    mobileBar.querySelectorAll(".mobile-tab-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.mobileTab;
        closeWordPopover();
        if (target === "me") {
          mobileMeMode = true;
          renderMobileTabBar();
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          mobileMeMode = false;
          state.bookmarkOnly = false;
          state.activeTab = target;
          state.activeSubtopic = "全部";
          openDislikePopoverId = null;
          saveState();
          renderAll();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    });
  }

  // PWA Service Worker & Native Install Prompt
  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  const installBtn = document.getElementById("installAppBtn");
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (installBtn) installBtn.classList.add("visible");
  });

  if (installBtn) {
    installBtn.addEventListener("click", async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        showToast("正在安装 Daily Cognition 到桌面...");
      }
      deferredInstallPrompt = null;
      installBtn.classList.remove("visible");
    });
  }

  document.getElementById("bookmarkFilterBtn").addEventListener("click", () => {
    mobileMeMode = false;
    state.bookmarkOnly = !state.bookmarkOnly;
    state.activeSubtopic = "全部";
    saveState();
    renderAll();
  });

  document.getElementById("hideDislikedBtn").addEventListener("click", () => {
    state.hideDisliked = !state.hideDisliked;
    saveState();
    renderSubtopicFilters();
    renderFeed();
  });

  const refreshTabTopBtn = document.getElementById("refreshTabBtn");
  if (refreshTabTopBtn) {
    refreshTabTopBtn.addEventListener("click", handleRefreshCurrentTab);
  }

  document.getElementById("toggleMaskBtn").addEventListener("click", () => {
    state.maskVocab = !state.maskVocab;
    state.revealedWords = {};
    saveState();
    renderVocabSection();
  });

  document.getElementById("resetPrefsBtn").addEventListener("click", () => {
    state.prefWeights = structuredClone(defaultState.prefWeights);
    state.mutedReasons = [];
    state.feedback = {};
    saveState();
    showToast("偏好画像权重已重置");
    renderAll();
  });

  document.getElementById("githubSyncModalBtn").addEventListener("click", openGhModal);
  document.getElementById("openGhFromSidebarBtn").addEventListener("click", openGhModal);
  document.getElementById("closeGhModalBtn").addEventListener("click", closeGhModal);
  document.getElementById("ghModalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "ghModalBackdrop") closeGhModal();
  });

  document.getElementById("saveGhTokenBtn").addEventListener("click", verifyAndSaveGhToken);
  document.getElementById("clearGhTokenBtn").addEventListener("click", () => {
    state.ghToken = "";
    state.ghUser = "";
    saveState();
    closeGhModal();
    renderNavStatus();
    renderSidebar();
    showToast("已断开 GitHub 账号连接");
  });

  document.getElementById("brandHome").addEventListener("click", (e) => {
    e.preventDefault();
    state.bookmarkOnly = false;
    state.activeTab = "v2g";
    state.activeSubtopic = "全部";
    saveState();
    renderAll();
  });

  // Global click-to-lookup word delegation & close handlers
  document.addEventListener("click", (e) => {
    const wordEl = e.target.closest(".lookup-word");
    if (wordEl) {
      e.stopPropagation();
      lookupWord(wordEl.dataset.lookup || wordEl.textContent, wordEl);
      return;
    }
    const pop = document.getElementById("wordPopover");
    if (pop && pop.classList.contains("open") && !pop.contains(e.target)) {
      closeWordPopover();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeWordPopover();
  });

  window.addEventListener("scroll", () => {
    if (activeLookupEl) closeWordPopover();
  }, { passive: true });

  function getTodayBjtIso() {
    const now = new Date();
    const bjtMs = now.getTime() + (now.getTimezoneOffset() + 480) * 60000;
    const d = new Date(bjtMs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  let autoUpdatePolling = false;

  async function triggerFullTodayUpdate(isAuto = false) {
    const repo = (state.ghRepo || detectGitHubPagesRepo()).trim();
    const banner = document.getElementById("staleUpdateBanner");
    const textEl = document.getElementById("staleUpdateText");
    const btnEl = document.getElementById("staleUpdateBtn");
    const todayIso = getTodayBjtIso();

    if (!state.ghToken || !repo) {
      if (banner && textEl && btnEl) {
        banner.classList.add("visible");
        textEl.textContent = `📅 当前显示 ${DATA.date || "往期"} 内容，绑定含 workflow 权限的 GitHub Token 后打开 App 即可自动更新今日内容`;
        btnEl.textContent = "去绑定";
        btnEl.onclick = () => openGhModal();
      }
      return;
    }

    if (autoUpdatePolling) return;
    autoUpdatePolling = true;
    if (banner) banner.classList.add("visible");
    if (textEl) textEl.textContent = `✨ 检测到今日（${todayIso}）尚未更新，正在云端自动抓取生成（约 45 秒）...`;
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.textContent = "更新中...";
    }

    try {
      const res = await fetch(
        `https://api.github.com/repos/${repo}/actions/workflows/daily-digest.yml/dispatches`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${state.ghToken}`,
            Accept: "application/vnd.github+json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            ref: "main",
            inputs: { target_tab: "all" }
          })
        }
      );

      if (res.status !== 204 && !res.ok) {
        autoUpdatePolling = false;
        if (textEl) {
          textEl.textContent = `📅 今日（${todayIso}）尚未更新：请重新生成勾选 public_repo + workflow 权限的 Token 即可在手机一键自动更新`;
        }
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.textContent = "更新 Token";
          btnEl.onclick = () => openGhModal();
        }
        return;
      }

      // Poll live data/latest.json every 8 seconds (up to 15 tries = 2 min)
      let tries = 0;
      const poll = setInterval(async () => {
        tries += 1;
        try {
          const checkRes = await fetch(`./data/latest.json?t=${Date.now()}`, { cache: "no-store" });
          if (checkRes.ok) {
            const fresh = await checkRes.json();
            if (fresh && fresh.date === todayIso && Array.isArray(fresh.items) && fresh.items.length) {
              clearInterval(poll);
              autoUpdatePolling = false;
              DATA = fresh;
              CET6_MAP = getCet6Map();
              if (banner) banner.classList.remove("visible");
              renderAll();
              showToast(`✓ 今日（${todayIso}）最新内容已自动更新完成！`);
              return;
            }
          }
        } catch {}
        if (tries >= 15) {
          clearInterval(poll);
          autoUpdatePolling = false;
          if (textEl) textEl.textContent = "云端已生成完毕，点击右侧按钮刷新页面即可查看今日内容";
          if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = "立即刷新";
            btnEl.onclick = () => window.location.reload();
          }
        }
      }, 8000);
    } catch (err) {
      autoUpdatePolling = false;
      if (textEl) textEl.textContent = `自动更新触发失败：${err.message}`;
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.textContent = "重试更新";
        btnEl.onclick = () => triggerFullTodayUpdate(false);
      }
    }
  }

  function checkDailyStaleAndAutoCatchUp() {
    if (!window.location.protocol.startsWith("http")) return;
    const todayIso = getTodayBjtIso();
    if (!DATA || !DATA.date || DATA.date >= todayIso) return;

    const autoKey = `daily_cognition_auto_triggered_${todayIso}`;
    const alreadyTried = sessionStorage.getItem(autoKey);
    const banner = document.getElementById("staleUpdateBanner");
    const textEl = document.getElementById("staleUpdateText");
    const btnEl = document.getElementById("staleUpdateBtn");

    if (state.ghToken && !alreadyTried) {
      sessionStorage.setItem(autoKey, "1");
      triggerFullTodayUpdate(true);
    } else if (banner && textEl && btnEl) {
      banner.classList.add("visible");
      textEl.textContent = `📅 当前仍为 ${DATA.date} 内容，点击立即在云端拉取今日（${todayIso}）更新`;
      btnEl.textContent = "立即更新今日";
      btnEl.onclick = () => triggerFullTodayUpdate(false);
    }
  }

  // Load live data/latest.json when served over HTTP(S); seamlessly fall back to embedded DATA on file://
  async function bootApp() {
    if (window.location.protocol.startsWith("http")) {
      try {
        const res = await fetch(`./data/latest.json?t=${Date.now()}`, { cache: "no-store" });
        if (res.ok) {
          const liveData = await res.json();
          if (liveData && Array.isArray(liveData.items) && liveData.items.length) {
            DATA = liveData;
            CET6_MAP = getCet6Map();
          }
        }
      } catch {
        // fallback to embedded DATA
      }
    }
    renderAll();
    checkDailyStaleAndAutoCatchUp();
  }

  // Initial boot
  bootApp();
})();
