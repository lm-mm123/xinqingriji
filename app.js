/* ============ 心情日记 - 核心应用逻辑 ============ */

// ==================== 数据管理 ====================
const STORAGE_KEY = 'mood_diary_data_v2';
const SETTINGS_KEY = 'mood_diary_settings';

// 默认日记本
const DEFAULT_NOTEBOOKS = [
    { id: 'nb_default', name: '生活日记', icon: '📔', color: '#4a90d9', createdAt: new Date().toISOString() },
    { id: 'nb_work', name: '工作日志', icon: '💼', color: '#e67e22', createdAt: new Date().toISOString() },
    { id: 'nb_travel', name: '旅行日记', icon: '✈️', color: '#26a69a', createdAt: new Date().toISOString() }
];

function loadData() {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY));
        if (!raw) return createDefaultData();
        // 兼容旧数据迁移
        if (!raw.notebooks) {
            return migrateOldData(raw);
        }
        return raw;
    } catch { return createDefaultData(); }
}

function createDefaultData() {
    return {
        notebooks: DEFAULT_NOTEBOOKS.map(nb => ({ ...nb, createdAt: new Date().toISOString() })),
        currentNotebookId: 'nb_default',
        treeholes: [],
        achievements: {}
    };
}

function migrateOldData(oldData) {
    // 将旧版单一日记本数据迁移到新结构
    const defaultNb = { ...DEFAULT_NOTEBOOKS[0], createdAt: new Date().toISOString() };
    return {
        notebooks: [defaultNb],
        currentNotebookId: defaultNb.id,
        treeholes: oldData.treeholes || [],
        achievements: oldData.achievements || {}
    };
}

function saveData(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function loadSettings() {
    try {
        const defaults = { theme: 'sky', fontSize: 16, privacyLock: true, password: '123456', nickname: '', avatar: '' };
        return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY)) };
    } catch { return { theme: 'sky', fontSize: 16, privacyLock: true, password: '123456', nickname: '', avatar: '' }; }
}

function saveSettings(s) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

let appData = loadData();
let settings = loadSettings();

// ==================== 日记本操作辅助函数 ====================
function getCurrentNotebook() {
    return appData.notebooks.find(nb => nb.id === appData.currentNotebookId) || appData.notebooks[0];
}

function getCurrentDiaries() {
    const nb = getCurrentNotebook();
    return nb ? (nb.diaries || []) : [];
}

function saveCurrentDiaries(diaries) {
    const nb = getCurrentNotebook();
    if (nb) {
        nb.diaries = diaries;
        saveData(appData);
    }
}

// 全局快捷访问（兼容旧代码）
Object.defineProperty(window, '_diaries', {
    get() { return getCurrentDiaries(); },
    set(v) { saveCurrentDiaries(v); }
});

// ==================== 图片灯箱 ====================
function initImageLightbox() {
    const lightbox = document.getElementById('imageLightbox');
    const lightboxImg = lightbox.querySelector('.lightbox-img');
    const closeBtn = lightbox.querySelector('.lightbox-close');

    function open(src) {
        lightboxImg.src = src;
        lightbox.classList.add('active');
        document.body.style.overflow = 'hidden';
    }

    function close() {
        lightbox.classList.remove('active');
        document.body.style.overflow = '';
        // 延迟清除 src，让过渡动画完成
        setTimeout(() => { lightboxImg.src = ''; }, 300);
    }

    closeBtn.addEventListener('click', close);
    lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox) close();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && lightbox.classList.contains('active')) close();
    });

    // 暴露到全局供列表/记忆页调用
    window.openImageLightbox = open;
}

// ==================== OCR 手写识别 ====================
function initOCR() {
    const ocrBtn = document.getElementById('ocrBtn');
    const ocrModal = document.getElementById('ocrModal');
    const ocrClose = document.getElementById('ocrClose');
    const ocrFileInput = document.getElementById('ocrFileInput');
    const ocrUploadZone = document.getElementById('ocrUploadZone');
    const ocrPreview = document.getElementById('ocrPreview');
    const ocrPreviewImg = document.getElementById('ocrPreviewImg');
    const ocrReselect = document.getElementById('ocrReselect');
    const ocrStart = document.getElementById('ocrStart');
    const ocrProgress = document.getElementById('ocrProgress');
    const ocrProgressFill = document.getElementById('ocrProgressFill');
    const ocrProgressText = document.getElementById('ocrProgressText');
    const ocrResult = document.getElementById('ocrResult');
    const ocrResultText = document.getElementById('ocrResultText');
    const ocrRetry = document.getElementById('ocrRetry');
    const ocrCopy = document.getElementById('ocrCopy');
    const ocrInsert = document.getElementById('ocrInsert');

    let currentImageData = null;
    let ocrWorker = null;
    let isLoadingWorker = false;

    // 打开弹窗
    ocrBtn.addEventListener('click', () => {
        resetOcrUI();
        ocrModal.classList.add('active');
        document.body.style.overflow = 'hidden';
    });

    // 关闭弹窗
    function closeModal() {
        ocrModal.classList.remove('active');
        document.body.style.overflow = '';
    }
    ocrClose.addEventListener('click', closeModal);
    ocrModal.addEventListener('click', (e) => {
        if (e.target === ocrModal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && ocrModal.classList.contains('active')) closeModal();
    });

    function resetOcrUI() {
        ocrUploadZone.style.display = '';
        ocrPreview.style.display = 'none';
        ocrProgress.style.display = 'none';
        ocrResult.style.display = 'none';
        ocrPreviewImg.src = '';
        ocrResultText.value = '';
        currentImageData = null;
        ocrProgressFill.style.width = '0%';
        ocrProgressText.textContent = '正在初始化识别引擎...';
    }

    // 点击上传区域
    ocrUploadZone.addEventListener('click', () => ocrFileInput.click());

    // 支持拖拽上传
    ocrUploadZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        ocrUploadZone.style.borderColor = 'var(--primary)';
        ocrUploadZone.style.background = 'var(--primary-light, #fff0f5)';
    });
    ocrUploadZone.addEventListener('dragleave', () => {
        ocrUploadZone.style.borderColor = '';
        ocrUploadZone.style.background = '';
    });
    ocrUploadZone.addEventListener('drop', (e) => {
        e.preventDefault();
        ocrUploadZone.style.borderColor = '';
        ocrUploadZone.style.background = '';
        const file = e.dataTransfer.files[0];
        if (file && file.type.startsWith('image/')) {
            loadImage(file);
        }
    });

    // 文件选择
    ocrFileInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) loadImage(file);
        ocrFileInput.value = '';
    });

    function loadImage(file) {
        const reader = new FileReader();
        reader.onload = (ev) => {
            currentImageData = ev.target.result;
            ocrPreviewImg.src = currentImageData;
            ocrUploadZone.style.display = 'none';
            ocrPreview.style.display = '';
            ocrProgress.style.display = 'none';
            ocrResult.style.display = 'none';
        };
        reader.readAsDataURL(file);
    }

    // 重新选择
    ocrReselect.addEventListener('click', resetOcrUI);

    // 懒加载 Tesseract Worker
    async function getWorker() {
        if (ocrWorker) return ocrWorker;
        if (isLoadingWorker) {
            // 等待已在进行中的加载
            return new Promise((resolve) => {
                const check = setInterval(() => {
                    if (ocrWorker) { clearInterval(check); resolve(ocrWorker); }
                }, 200);
            });
        }
        isLoadingWorker = true;
        ocrProgressText.textContent = '正在下载识别引擎（首次约需加载 4MB，请耐心等待）...';
        try {
            ocrWorker = await Tesseract.createWorker('chi_sim+eng', 1, {
                logger: (m) => {
                    if (m.status === 'recognizing text') {
                        const pct = Math.round(m.progress * 100);
                        ocrProgressFill.style.width = pct + '%';
                        ocrProgressText.textContent = `正在识别文字... ${pct}%`;
                    } else if (m.status === 'loading tesseract core') {
                        ocrProgressText.textContent = '正在加载识别核心...';
                    } else if (m.status === 'initializing tesseract') {
                        ocrProgressText.textContent = '正在初始化...';
                    } else if (m.status === 'loading language traineddata') {
                        ocrProgressText.textContent = '正在下载中文语言包...';
                    }
                }
            });
            return ocrWorker;
        } finally {
            isLoadingWorker = false;
        }
    }

    // 开始识别
    ocrStart.addEventListener('click', async () => {
        if (!currentImageData) return;

        ocrPreview.style.display = 'none';
        ocrProgress.style.display = '';
        ocrResult.style.display = 'none';
        ocrProgressFill.style.width = '0%';

        try {
            const worker = await getWorker();
            ocrProgressText.textContent = '正在识别文字...';
            const { data: { text } } = await worker.recognize(currentImageData);

            const cleaned = text
                .replace(/[ \t]+/g, ' ')      // 合并多余空格
                .replace(/\n{3,}/g, '\n\n')   // 合并多余空行
                .trim();

            ocrResultText.value = cleaned;
            ocrProgress.style.display = 'none';
            ocrResult.style.display = '';
        } catch (err) {
            ocrProgressText.textContent = '❌ 识别失败：' + (err.message || '未知错误');
            ocrProgressFill.style.background = '#ff6b6b';
            console.error('OCR Error:', err);
        }
    });

    // 重新识别
    ocrRetry.addEventListener('click', () => {
        ocrStart.click();
    });

    // 复制结果
    ocrCopy.addEventListener('click', async () => {
        const text = ocrResultText.value.trim();
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            const orig = ocrCopy.textContent;
            ocrCopy.textContent = '✅ 已复制';
            ocrCopy.style.color = '#27ae60';
            setTimeout(() => {
                ocrCopy.textContent = orig;
                ocrCopy.style.color = '';
            }, 1500);
        } catch {
            ocrResultText.select();
            document.execCommand('copy');
            ocrCopy.textContent = '✅ 已复制';
            setTimeout(() => { ocrCopy.textContent = '📋 复制'; }, 1500);
        }
    });

    // 填入日记
    ocrInsert.addEventListener('click', () => {
        const text = ocrResultText.value.trim();
        if (!text) return;
        const diaryContent = document.getElementById('diaryContent');
        if (diaryContent) {
            const current = diaryContent.value.trim();
            diaryContent.value = current ? current + '\n\n' + text : text;
            // 触发 input 事件以便自动保存检测
            diaryContent.dispatchEvent(new Event('input', { bubbles: true }));
            // 滚动到内容区
            diaryContent.scrollIntoView({ behavior: 'smooth', block: 'center' });
            diaryContent.focus();
        }
        closeModal();
    });
}

// ==================== 欢迎页 ====================
function initWelcome() {
    const welcomeScreen = document.getElementById('welcomeScreen');
    const enterBtn = document.getElementById('enterBtn');
    const lockScreen = document.getElementById('lockScreen');
    const app = document.getElementById('app');

    enterBtn.addEventListener('click', () => {
        welcomeScreen.classList.add('hidden');
        // 如果有隐私锁，显示锁屏；否则直接显示应用
        if (settings.privacyLock) {
            lockScreen.classList.remove('hidden');
            initLockScreen();
        } else {
            app.classList.remove('hidden');
        }
    });
}

// ==================== 锁屏 ====================
function initLockScreen() {
    const input = document.getElementById('lockPassword');
    const dots = document.querySelectorAll('.lock-dots .dot');
    const error = document.getElementById('lockError');
    const submit = document.getElementById('lockSubmit');
    const lockScreen = document.getElementById('lockScreen');
    const app = document.getElementById('app');

    input.addEventListener('input', () => {
        dots.forEach((d, i) => d.classList.toggle('filled', i < input.value.length));
    });

    submit.addEventListener('click', () => {
        if (input.value === settings.password) {
            lockScreen.classList.add('hidden');
            app.classList.remove('hidden');
            error.textContent = '';
        } else {
            error.textContent = '密码错误，请重试';
            input.value = '';
            dots.forEach(d => d.classList.remove('filled'));
        }
    });

    input.addEventListener('keydown', e => { if (e.key === 'Enter') submit.click(); });
}

// ==================== 侧边栏导航 ====================
function switchPage(pageName) {
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    const targetNav = document.querySelector(`.nav-item[data-page="${pageName}"]`);
    if (targetNav) targetNav.classList.add('active');

    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    const targetPage = document.getElementById('page-' + pageName);
    if (targetPage) targetPage.classList.add('active');

    // 触发各页面初始化
    if (pageName === 'stats') renderStats();
    if (pageName === 'calendar') renderCalendar();
    if (pageName === 'list') renderDiaryList();
    if (pageName === 'memory') renderMemoryPage();
    if (pageName === 'achievements') renderAchievements();
    if (pageName === 'heal') initHealPage();
    if (pageName === 'treehole') renderMyTreeholes();
    // 日记本切换器保持在侧边栏
    if (pageName === 'diary') {
        updateStreak();
    }
}

function initNavigation() {
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            switchPage(this.dataset.page);
        });
    });

    const toggleBtn = document.getElementById('sidebarToggle');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            document.getElementById('sidebar').classList.toggle('collapsed');
        });
    }
}

// ==================== 心情映射 ====================
const moodMap = {
    happy:    { emoji: '😊', label: '开心',   color: '#ff6b6b', desc: '心情美美的！' },
    excited:  { emoji: '🤩', label: '兴奋',   color: '#00cec9', desc: '能量满满！' },
    hopeful:  { emoji: '🌟', label: '期待',   color: '#feca57', desc: '未来可期！' },
    grateful: { emoji: '🙏', label: '感恩',   color: '#55efc4', desc: '谢谢一切！' },
    moved:    { emoji: '🥲', label: '感动',   color: '#ff9ff3', desc: '被治愈了！' },
    calm:     { emoji: '😐', label: '平静',   color: '#74b9ff', desc: '岁月静好~' },
    confused: { emoji: '🤔', label: '困惑',   color: '#c8d6e5', desc: '有点迷茫…' },
    tired:    { emoji: '😴', label: '疲惫',   color: '#a0aab4', desc: '需要休息~' },
    bored:    { emoji: '🥱', label: '无聊',   color: '#8395a7', desc: '无事可做…' },
    anxious:  { emoji: '😰', label: '焦虑',   color: '#fdcb6e', desc: '心慌慌…' },
    sad:      { emoji: '😢', label: '难过',   color: '#a29bfe', desc: '有点低落…' },
    angry:    { emoji: '😡', label: '生气',   color: '#fd79a8', desc: '别惹我！' }
};

let selectedMood = null;

// ==================== 陪伴玩偶 ====================
const dollEncourage = [
    '🌿 呼~呼~ 龙猫来给你打气啦！今天也要加油哦！',
    '☂️ 下雨也不怕，我会一直为你撑着伞~',
    '🌟 你写下的每个字，都像星星一样闪闪发光！',
    '🍃 躺在森林里听风的声音，心情会变好哦~',
    '🎶 要不要一起在月光下跳舞？你的努力我都看在眼里！',
    '🌸 森林里的小精灵们都在为你加油呢！',
    '✨ 今天的你，比昨天又进步了一点点！',
    '🍀 龙猫巴士说：好运马上就到站啦！',
    '🐱 呼噜噜~ 累了就上来坐坐，我的肚子很软哦~',
    '💖 小梅说：认真记录生活的你，是最温暖的人！',
];

const dollCongrats = [
    '🎉 呼噜噜~龙猫为你欢呼！又一篇日记完成啦！',
    '🥳 龙猫巴士载着你的回忆，驶向美好的未来！',
    '🌿 森林里的橡果子又多了一颗，因为你又记录了一天~',
    '🏆 恭喜！小梅和小月都为你感到骄傲呢！',
    '🎀 每一篇日记都是种在心里的种子，总有一天会开出花来~',
    '🌈 龙猫说：这篇日记写得真好，以后回看会像魔法一样感动！',
    '🌟 记录完成！你已经连续坚持了，龙猫巴士加速前进！',
    '💐 橡果子撒花~日记安全存入森林宝库！',
    '🦋 森林精灵们围过来啦，它们最喜欢你的故事了！',
    '🎪 好耶！龙猫把日记藏在最大的樟树洞里，永远安全！',
];

const dollFaces = {
    default: '🐱🌿☂️',
    happy: '🐱✨🌿',
    calm: '🐱😴💤',
    excited: '🐱🌟🎶',
    tired: '🐱🥱🍃',
    moved: '🐱🥲💕',
    sad: '🐱😢🌧️',
    sparkle: '🐱✨🌟',
};

function initCompanionDoll() {
    const doll = document.getElementById('companionDoll');
    const avatar = document.getElementById('dollAvatar');
    const bubble = document.getElementById('dollBubble');
    const sparkles = document.getElementById('dollSparkles');

    if (!doll) return;

    let bubbleTimer = null;
    let lastClickTime = 0;

    // 根据连续打卡天数和最近心情决定玩偶状态
    function getDollState() {
        const streak = calculateStreak();
        // 获取最近一篇日记的心情
        const recentDiaries = [...getCurrentDiaries()].sort((a, b) => new Date(b.date) - new Date(a.date));
        const lastMood = recentDiaries.length > 0 ? recentDiaries[0].mood : null;

        // 根据打卡天数决定基础状态
        if (streak >= 30) return 'excited';
        if (streak >= 14) return 'happy';
        if (streak >= 7) return 'calm';
        if (streak >= 3) return 'moved';

        // 根据最近心情决定
        if (lastMood) {
            const positiveMoods = ['happy', 'excited', 'hopeful', 'grateful', 'moved'];
            const negativeMoods = ['sad', 'angry', 'anxious', 'tired', 'bored'];
            if (positiveMoods.includes(lastMood)) return 'happy';
            if (negativeMoods.includes(lastMood)) return 'sad';
            return 'calm';
        }

        return 'default';
    }

    function updateDollAppearance() {
        const state = getDollState();
        // 更新背景状态类
        Object.keys(dollFaces).forEach(s => avatar.classList.remove('state-' + s));
        avatar.classList.add('state-' + state);
    }

    // 显示气泡文字
    function showBubble(text, type = '') {
        clearTimeout(bubbleTimer);
        bubble.className = 'doll-bubble ' + type;
        bubble.textContent = text;
        bubble.classList.add('show');
        bubbleTimer = setTimeout(() => {
            bubble.classList.remove('show');
        }, 4000);
    }

    // 撒星星粒子
    function emitSparkles() {
        const emojis = ['🌰', '🍃', '🌿', '✨', '⭐', '🌟', '🌸', '🦋', '💚', '🌙'];
        sparkles.innerHTML = '';
        for (let i = 0; i < 8; i++) {
            const el = document.createElement('span');
            el.className = 'doll-sparkle';
            el.textContent = emojis[Math.floor(Math.random() * emojis.length)];
            el.style.setProperty('--sx', (Math.random() - 0.5) * 60 + 'px');
            el.style.setProperty('--sy', (Math.random() * -40 - 20) + 'px');
            el.style.setProperty('--ex', (Math.random() - 0.5) * 120 + 'px');
            el.style.setProperty('--ey', (Math.random() * -80 - 40) + 'px');
            el.style.animationDelay = Math.random() * 0.2 + 's';
            el.style.left = (Math.random() - 0.5) * 60 + 'px';
            sparkles.appendChild(el);
        }
        setTimeout(() => { sparkles.innerHTML = ''; }, 1200);
    }

    // 点击玩偶 - 随机鼓励语 + 弹跳动画
    doll.addEventListener('click', () => {
        const now = Date.now();
        if (now - lastClickTime < 800) return; // 防连点
        lastClickTime = now;

        // 随机选一句鼓励语
        const msg = dollEncourage[Math.floor(Math.random() * dollEncourage.length)];
        showBubble(msg);

        // 弹跳动画
        avatar.classList.add('bouncing');
        emitSparkles();

        setTimeout(() => {
            avatar.classList.remove('bouncing');
        }, 600);
    });

    // 保存日记后显示祝贺语
    window.showDollCongrats = function() {
        const streak = calculateStreak();
        const msg = dollCongrats[Math.floor(Math.random() * dollCongrats.length)];
        // 如果连续打卡天数>=3，在祝贺语中加入天数
        const streakMsg = streak >= 3 ? msg.replace('你已经连续坚持了', `你已经连续坚持了 ${streak} 天，`) : msg;
        showBubble(streakMsg, 'congrats');

        // 弹跳动画
        avatar.classList.add('bouncing');
        emitSparkles();

        setTimeout(() => {
            updateDollAppearance();
            avatar.classList.remove('bouncing');
        }, 1000);
    };

    // 初始化外观
    updateDollAppearance();
}

function getAllUsedTags() {
    const tagSet = new Set();
    const diaries = getCurrentDiaries();
    diaries.forEach(d => {
        if (d.tags) d.tags.forEach(t => tagSet.add(t));
    });
    return Array.from(tagSet).sort();
}

// ==================== 拍立得动画 ====================
function showPolaroid(diary) {
    const overlay = document.getElementById('polaroidOverlay');
    const card = document.getElementById('polaroidCard');
    const moodEl = document.getElementById('polaroidMood');
    const titleEl = document.getElementById('polaroidTitle');
    const contentEl = document.getElementById('polaroidContent');
    const dateEl = document.getElementById('polaroidDate');
    const saveBtn = document.getElementById('polaroidSaveBtn');

    if (!overlay) return;

    const moodInfo = moodMap[diary.mood];
    moodEl.textContent = moodInfo ? moodInfo.emoji : '📝';

    titleEl.textContent = diary.title;
    contentEl.textContent = diary.content;

    // 日期格式：简短的 "2026年5月31日"
    const d = new Date(diary.date);
    dateEl.textContent = `${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日`;

    // 随机微小旋转，更真实
    const rotation = (Math.random() - 0.5) * 6;
    card.style.transform = `rotate(${rotation}deg) scale(0.7)`;

    overlay.classList.add('show');
    requestAnimationFrame(() => {
        card.style.transform = `rotate(${rotation}deg) scale(1)`;
    });

    // 点击遮罩关闭
    overlay.onclick = function(e) {
        if (e.target === overlay) {
            overlay.classList.remove('show');
        }
    };

    // 保存按钮
    saveBtn.onclick = function(e) {
        e.stopPropagation();
        savePolaroidAsImage();
    };
}

// 将拍立得卡片保存为图片 - 日系便签风
function savePolaroidAsImage() {
    const card = document.getElementById('polaroidCard');

    const moodEl = document.getElementById('polaroidMood');
    const dateEl = document.getElementById('polaroidDate');
    const titleEl = document.getElementById('polaroidTitle');
    const contentEl = document.getElementById('polaroidContent');

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    const padding = 32;
    const photoPadding = 26;
    const cardWidth = 400;
    const fontSize = 14;
    const lineHeight = 24;
    const tapeHeight = 20; // 和纸胶带高度

    // 先测量内容高度
    ctx.font = `bold 17px "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif`;
    const titleLines = wrapText(ctx, titleEl.textContent, cardWidth - photoPadding * 2);
    const titleHeight = titleLines.length * 26;

    ctx.font = `${fontSize}px "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif`;
    const contentLines = wrapText(ctx, contentEl.textContent, cardWidth - photoPadding * 2);
    const contentHeight = contentLines.length * lineHeight;

    const topRowHeight = 36;
    const photoHeight = photoPadding + topRowHeight + 14 + titleHeight + 10 + contentHeight + photoPadding;
    const bottomHeight = 50;
    const totalHeight = tapeHeight + padding + photoHeight + bottomHeight + padding;

    canvas.width = cardWidth;
    canvas.height = totalHeight;

    // ============ 底色：浅米色/奶油色 ============
    ctx.fillStyle = '#fdfaf3';
    ctx.fillRect(0, 0, cardWidth, totalHeight);

    // ============ 纸张纹理（细微噪点） ============
    const imageData = ctx.getImageData(0, 0, cardWidth, totalHeight);
    for (let i = 0; i < imageData.data.length; i += 4) {
        const noise = (Math.random() - 0.5) * 8;
        imageData.data[i] = Math.min(255, Math.max(0, imageData.data[i] + noise));
        imageData.data[i + 1] = Math.min(255, Math.max(0, imageData.data[i + 1] + noise));
        imageData.data[i + 2] = Math.min(255, Math.max(0, imageData.data[i + 2] + noise));
    }
    ctx.putImageData(imageData, 0, 0);

    // ============ 柔和阴影 ============
    ctx.shadowColor = 'rgba(0,0,0,0.12)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 4;

    // ============ 便签主体（圆角矩形） ============
    const cardX = 4, cardY = 4;
    const cardW = cardWidth - 8, cardH = totalHeight - 8;
    const radius = 12;

    ctx.beginPath();
    ctx.moveTo(cardX + radius, cardY);
    ctx.lineTo(cardX + cardW - radius, cardY);
    ctx.quadraticCurveTo(cardX + cardW, cardY, cardX + cardW, cardY + radius);
    ctx.lineTo(cardX + cardW, cardY + cardH - radius);
    ctx.quadraticCurveTo(cardX + cardW, cardY + cardH, cardX + cardW - radius, cardY + cardH);
    ctx.lineTo(cardX + radius, cardY + cardH);
    ctx.quadraticCurveTo(cardX, cardY + cardH, cardX, cardY + cardH - radius);
    ctx.lineTo(cardX, cardY + radius);
    ctx.quadraticCurveTo(cardX, cardY, cardX + radius, cardY);
    ctx.closePath();
    ctx.fillStyle = '#fdfaf3';
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;

    // ============ 顶部和纸胶带 ============
    const tapeColors = ['#f5e6d3', '#e8dcc8', '#f0e6d8', '#d4c4a8', '#e8d5b7'];
    const tapeColor = tapeColors[Math.floor(Math.random() * tapeColors.length)];

    // 左侧胶带
    ctx.save();
    ctx.translate(50, tapeHeight / 2);
    ctx.rotate(-0.12);
    ctx.fillStyle = tapeColor;
    ctx.globalAlpha = 0.85;
    roundRect(ctx, -8, -tapeHeight / 2, 110, tapeHeight, 3);
    ctx.fill();
    // 胶带纹理线
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-2, -tapeHeight / 2 + 3);
    ctx.lineTo(-2, tapeHeight / 2 - 3);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(6, -tapeHeight / 2 + 4);
    ctx.lineTo(6, tapeHeight / 2 - 4);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();

    // 右侧胶带
    ctx.save();
    ctx.translate(cardWidth - 50, tapeHeight / 2);
    ctx.rotate(0.08);
    ctx.fillStyle = tapeColor;
    ctx.globalAlpha = 0.85;
    roundRect(ctx, -102, -tapeHeight / 2, 110, tapeHeight, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-94, -tapeHeight / 2 + 3);
    ctx.lineTo(-94, tapeHeight / 2 - 3);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();

    // ============ 照片区域（浅米色底 + 柔和边框） ============
    const photoX = padding;
    const photoY = padding + tapeHeight;
    ctx.fillStyle = '#fffef9';
    ctx.strokeStyle = 'rgba(180,160,140,0.3)';
    ctx.lineWidth = 1.2;
    roundRect(ctx, photoX, photoY, cardWidth - padding * 2, photoHeight, 4);
    ctx.fill();
    ctx.stroke();

    // ============ 绘制第一排：日期 + 心情 ============
    const rowY = photoY + photoPadding;
    ctx.fillStyle = '#8c7b6b';
    ctx.font = `500 13px "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif`;
    ctx.textAlign = 'left';
    ctx.fillText(dateEl.textContent, photoX + photoPadding, rowY + 10);

    ctx.font = `36px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", serif`;
    ctx.textAlign = 'right';
    ctx.fillText(moodEl.textContent, cardWidth - padding - photoPadding, rowY + 14);

    // ============ 绘制标题 ============
    ctx.fillStyle = '#4a3f35';
    ctx.font = `bold 17px "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif`;
    ctx.textAlign = 'left';
    const titleStartY = rowY + topRowHeight + 14;
    titleLines.forEach((line, i) => {
        ctx.fillText(line, photoX + photoPadding, titleStartY + i * 26 + 18);
    });

    // ============ 绘制内容 ============
    ctx.fillStyle = '#5c4f42';
    ctx.font = `${fontSize}px "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif`;
    const contentStartY = titleStartY + titleHeight + 10;
    contentLines.forEach((line, i) => {
        ctx.fillText(line, photoX + photoPadding, contentStartY + i * lineHeight + 18);
    });

    // ============ 分隔线 ============
    const bottomY = photoY + photoHeight;
    ctx.strokeStyle = 'rgba(180,160,140,0.25)';
    ctx.lineWidth = 0.8;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.moveTo(photoX + photoPadding, bottomY + 8);
    ctx.lineTo(cardWidth - padding - photoPadding, bottomY + 8);
    ctx.stroke();
    ctx.setLineDash([]);

    // ============ 底部签名区 ============
    ctx.fillStyle = '#a89888';
    ctx.font = `italic 13px "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif`;
    ctx.textAlign = 'center';
    ctx.fillText('— 今日の记忆 —', cardWidth / 2, bottomY + bottomHeight / 2 + 3);

    // 右下角小装饰
    ctx.font = `10px "LXGW WenKai", "PingFang SC", "Microsoft YaHei", serif`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#c8b8a8';
    const nowDate = new Date();
    ctx.fillText(`✎ ${nowDate.getFullYear()}.${nowDate.getMonth()+1}.${nowDate.getDate()}`, cardWidth - padding - photoPadding, bottomY + bottomHeight - 10);

    // 导出
    canvas.toBlob(function(blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const now = new Date();
        a.href = url;
        a.download = `日系便签_${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}.png`;
        a.click();
        URL.revokeObjectURL(url);
    }, 'image/png');
}

// 圆角矩形辅助函数
function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
}

// 文字换行辅助
function wrapText(ctx, text, maxWidth) {
    const lines = [];
    if (!text) return lines;
    const paragraphs = text.split('\n');
    paragraphs.forEach(para => {
        if (para === '') {
            lines.push('');
            return;
        }
        let line = '';
        for (let i = 0; i < para.length; i++) {
            const testLine = line + para[i];
            const metrics = ctx.measureText(testLine);
            if (metrics.width > maxWidth && line.length > 0) {
                lines.push(line);
                line = para[i];
            } else {
                line = testLine;
            }
        }
        if (line) lines.push(line);
    });
    return lines;
}

// ==================== 写日记 ====================
function initDiaryPage() {
    initCompanionDoll();

    const moodBtns = document.querySelectorAll('.mood-btn');
    const diaryTitle = document.getElementById('diaryTitle');
    const diaryContent = document.getElementById('diaryContent');
    const saveBtn = document.getElementById('saveDiary');
    const autoSaveHint = document.getElementById('autoSaveHint');
    const diaryDate = document.getElementById('diaryDate');
    const imageInput = document.getElementById('diaryImageInput');
    const imagePreview = document.getElementById('diaryImagePreview');
    const tagInput = document.getElementById('tagInput');
    const diaryTagList = document.getElementById('diaryTagList');
    const tagSuggestions = document.getElementById('tagSuggestions');

    let diaryImages = [];
    let currentTags = [];

    // 刷新建议标签
    function refreshSuggestions() {
        allTags = getAllUsedTags();
        if (allTags.length === 0) {
            tagSuggestions.classList.remove('show');
            return;
        }
        const unused = allTags.filter(t => !currentTags.includes(t));
        if (unused.length === 0) {
            tagSuggestions.classList.remove('show');
            return;
        }
        tagSuggestions.innerHTML = unused.map(t =>
            `<span class="tag-suggestion-btn" data-tag="${escapeHtml(t)}">+ ${escapeHtml(t)}</span>`
        ).join('');
        tagSuggestions.classList.add('show');

        // 点击建议标签
        tagSuggestions.querySelectorAll('.tag-suggestion-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                addTag(btn.dataset.tag);
                tagInput.focus();
            });
        });
    }

    function renderTags() {
        diaryTagList.innerHTML = currentTags.map(t => `
            <span class="tag-badge">
                ${escapeHtml(t)}
                <span class="tag-remove" data-tag="${escapeHtml(t)}">×</span>
            </span>
        `).join('');

        // 删除标签事件
        diaryTagList.querySelectorAll('.tag-remove').forEach(btn => {
            btn.addEventListener('click', () => {
                removeTag(btn.dataset.tag);
            });
        });
        refreshSuggestions();
    }

    function addTag(tag) {
        tag = tag.trim();
        if (!tag) return;
        if (currentTags.includes(tag)) return;
        if (currentTags.length >= 8) {
            alert('最多添加8个标签哦~');
            return;
        }
        currentTags.push(tag);
        renderTags();
    }

    function removeTag(tag) {
        currentTags = currentTags.filter(t => t !== tag);
        renderTags();
    }

    // 标签输入
    tagInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            addTag(tagInput.value);
            tagInput.value = '';
            tagInput.focus();
        }
        // 退格删除最后一个标签
        if (e.key === 'Backspace' && tagInput.value === '' && currentTags.length > 0) {
            currentTags.pop();
            renderTags();
        }
    });

    // 失焦时也尝试添加
    tagInput.addEventListener('blur', () => {
        setTimeout(() => {
            if (tagInput.value.trim()) {
                addTag(tagInput.value);
                tagInput.value = '';
            }
        }, 100);
    });

    // 聚焦时显示建议
    tagInput.addEventListener('focus', () => {
        refreshSuggestions();
    });

    function renderImagePreview() {
        imagePreview.innerHTML = diaryImages.map((src, i) => `
            <div class="img-wrap">
                <img src="${src}" alt="图片${i+1}" onclick="window.open('${src}')">
                <button class="img-del" onclick="removeDiaryImage(${i})" title="删除">×</button>
            </div>
        `).join('');
    }
    window.removeDiaryImage = function(index) {
        diaryImages.splice(index, 1);
        renderImagePreview();
    };

    // 图片上传
    imageInput.addEventListener('change', (e) => {
        const files = Array.from(e.target.files);
        files.forEach(file => {
            if (!file.type.startsWith('image/')) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                diaryImages.push(ev.target.result);
                renderImagePreview();
            };
            reader.readAsDataURL(file);
        });
        imageInput.value = '';
    });

    // 显示今天日期
    const today = new Date();
    diaryDate.textContent = `📅 ${today.getFullYear()}年${today.getMonth()+1}月${today.getDate()}日`;

    // 心情选择
    moodBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            moodBtns.forEach(b => b.classList.remove('selected'));
            btn.classList.add('selected');
            selectedMood = btn.dataset.mood;
        });
    });

    // 自动保存
    let autoSaveTimer;
    const autoSave = () => {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = setTimeout(() => {
            if (diaryContent.value.trim() || diaryTitle.value.trim()) {
                autoSaveHint.classList.add('show');
                setTimeout(() => autoSaveHint.classList.remove('show'), 2000);
            }
        }, 1500);
    };

    diaryTitle.addEventListener('input', autoSave);
    diaryContent.addEventListener('input', autoSave);

    // 保存日记
    saveBtn.addEventListener('click', () => {
        const title = diaryTitle.value.trim();
        const content = diaryContent.value.trim();

        if (!title) { alert('请输入日记标题'); return; }
        if (!content) { alert('请输入日记内容'); return; }
        if (!selectedMood) { alert('请选择今天的心情'); return; }

        const diary = {
            id: Date.now(),
            title,
            content,
            mood: selectedMood,
            tags: [...currentTags],
            date: new Date().toISOString(),
            pinned: false,
            images: diaryImages
        };

        // 检查今天是否已写过
        const todayStr = new Date().toDateString();
        const diaries = getCurrentDiaries();
        const existingIndex = diaries.findIndex(d => new Date(d.date).toDateString() === todayStr);

        if (existingIndex >= 0) {
            if (!confirm('今天已经写过日记了，要覆盖吗？')) return;
            diaries[existingIndex] = diary;
        } else {
            diaries.unshift(diary);
        }
        saveCurrentDiaries(diaries);
        saveData(appData);
        diaryTitle.value = '';
        diaryContent.value = '';
        diaryImages = [];
        currentTags = [];
        renderTags();
        renderImagePreview();
        selectedMood = null;
        moodBtns.forEach(b => b.classList.remove('selected'));
        autoSaveHint.textContent = '✅ 日记已保存！';
        autoSaveHint.classList.add('show');
        setTimeout(() => autoSaveHint.classList.remove('show'), 2000);

        checkAchievements();
        updateStreak();

        // 拍立得弹出
        showPolaroid(diary);

        // 玩偶祝贺
        if (window.showDollCongrats) {
            setTimeout(() => window.showDollCongrats(), 800);
        }
    });

    // 编辑模式：从列表跳转
    window.editDiary = function(id) {
        const diary = getCurrentDiaries().find(d => d.id === id);
        if (!diary) return;
        diaryTitle.value = diary.title;
        diaryContent.value = diary.content;
        diaryImages = diary.images || [];
        currentTags = diary.tags || [];
        renderTags();
        renderImagePreview();
        selectedMood = diary.mood;
        moodBtns.forEach(b => b.classList.toggle('selected', b.dataset.mood === diary.mood));
        document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
        document.querySelector('[data-page="diary"]').classList.add('active');
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        document.getElementById('page-diary').classList.add('active');
        window.scrollTo(0, 0);
    };
}

// ==================== 日记列表 ====================
let selectedFilterTag = null;

function renderDiaryList() {
    const listEl = document.getElementById('diaryList');
    const emptyEl = document.getElementById('diaryEmpty');
    const searchInput = document.getElementById('diarySearch');
    const moodFilter = document.getElementById('moodFilter');
    const tagFilterBar = document.getElementById('tagFilterBar');

    // 渲染标签筛选栏
    allTags = getAllUsedTags();
    if (allTags.length > 0) {
        tagFilterBar.innerHTML = `
            <span class="tag-filter-label">🏷️ 标签筛选：</span>
            <button class="tag-filter-btn ${selectedFilterTag === null ? 'active' : ''}" data-tag="">全部</button>
            ${allTags.map(t => `<button class="tag-filter-btn ${selectedFilterTag === t ? 'active' : ''}" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}
        `;
        tagFilterBar.querySelectorAll('.tag-filter-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                selectedFilterTag = btn.dataset.tag || null;
                filterAndRender();
            });
        });
    } else {
        tagFilterBar.innerHTML = '';
    }

    const filterAndRender = () => {
        const search = searchInput.value.toLowerCase();
        const mood = moodFilter.value;
        let diaries = [...getCurrentDiaries()];

        if (search) diaries = diaries.filter(d => d.title.toLowerCase().includes(search) || d.content.toLowerCase().includes(search));
        if (mood !== 'all') diaries = diaries.filter(d => d.mood === mood);
        if (selectedFilterTag) diaries = diaries.filter(d => d.tags && d.tags.includes(selectedFilterTag));

        // 置顶优先
        diaries.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || new Date(b.date) - new Date(a.date));

        if (diaries.length === 0) {
            listEl.innerHTML = '';
            emptyEl.style.display = 'block';
        } else {
            emptyEl.style.display = 'none';
            listEl.innerHTML = diaries.map(d => {
                const mood = moodMap[d.mood];
                const date = new Date(d.date);
                const dateStr = `${date.getFullYear()}/${date.getMonth()+1}/${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2,'0')}`;
                const preview = d.content.length > 100 ? d.content.slice(0, 100) + '...' : d.content;
                const imagesHtml = (d.images && d.images.length)
                    ? `<div class="diary-card-images">${d.images.map(src => `<img src="${src}" alt="" onclick="openImageLightbox('${src.replace(/'/g, "\\'")}'); event.stopPropagation();">`).join('')}</div>`
                    : '';
                const tagsHtml = (d.tags && d.tags.length)
                    ? `<div class="diary-card-tags">${d.tags.map(t => `<span class="diary-card-tag" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</span>`).join('')}</div>`
                    : '';
                return `
                <div class="diary-card" data-mood="${d.mood}">
                    <div class="diary-card-header">
                        <span class="diary-card-mood">${mood.emoji}</span>
                        <span class="diary-card-title">${d.pinned ? '📌 ' : ''}${escapeHtml(d.title)}</span>
                    </div>
                    <p class="diary-card-preview">${escapeHtml(preview)}</p>
                    ${tagsHtml}
                    ${imagesHtml}
                    <div class="diary-card-meta">
                        <span class="diary-card-date">${dateStr} · ${mood.label}</span>
                        <div class="diary-card-actions">
                            <button class="btn btn-small" onclick="editDiary(${d.id})">✏️</button>
                            <button class="btn btn-small" onclick="pinDiary(${d.id})">📌</button>
                            <button class="btn btn-small btn-danger" onclick="deleteDiary(${d.id})">🗑️</button>
                        </div>
                    </div>
                </div>`;
            }).join('');

            // 卡片上的标签点击筛选
            listEl.querySelectorAll('.diary-card-tag').forEach(tagEl => {
                tagEl.addEventListener('click', () => {
                    selectedFilterTag = tagEl.dataset.tag;
                    filterAndRender();
                });
            });
        }
    };

    searchInput.addEventListener('input', filterAndRender);
    moodFilter.addEventListener('change', filterAndRender);
    filterAndRender();
}

function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
}

window.deleteDiary = function(id) {
    if (!confirm('确定删除这篇日记吗？')) return;
    const diaries = getCurrentDiaries();
    saveCurrentDiaries(diaries.filter(d => d.id !== id));
    saveData(appData);
    renderDiaryList();
    renderCalendar();
    updateStreak();
};

window.pinDiary = function(id) {
    const diaries = getCurrentDiaries();
    const diary = diaries.find(d => d.id === id);
    if (diary) diary.pinned = !diary.pinned;
    saveCurrentDiaries(diaries);
    saveData(appData);
    renderDiaryList();
};

// ==================== 那年今日 ====================
function renderMemoryPage() {
    const yearTabsEl = document.getElementById('memoryYearTabs');
    const listEl = document.getElementById('memoryList');
    const emptyEl = document.getElementById('memoryEmpty');

    const today = new Date();
    const todayMonth = today.getMonth();      // 0-11
    const todayDay = today.getDate();          // 1-31
    const thisYear = today.getFullYear();

    // 找出往年（至少一年前）同月同日的日记，按年份分组
    const memoryMap = {}; // { year: [diary, ...] }
    getCurrentDiaries().forEach(d => {
        const dDate = new Date(d.date);
        // 必须至少是一年前的今天（不包括今年今天）
        if (dDate.getFullYear() >= thisYear) return;
        if (dDate.getMonth() === todayMonth && dDate.getDate() === todayDay) {
            const y = dDate.getFullYear();
            if (!memoryMap[y]) memoryMap[y] = [];
            memoryMap[y].push(d);
        }
    });

    const years = Object.keys(memoryMap).sort((a, b) => b - a); // 倒序：最近的年份在前

    if (years.length === 0) {
        yearTabsEl.innerHTML = '';
        listEl.innerHTML = '';
        emptyEl.style.display = 'block';
        return;
    }

    emptyEl.style.display = 'none';

    // 渲染年份标签
    yearTabsEl.innerHTML = years.map((y, idx) => {
        const activeClass = idx === 0 ? ' active' : '';
        return `<button class="memory-year-btn${activeClass}" data-year="${y}">${y}年</button>`;
    }).join('');

    // 默认显示最近一年的
    let selectedYear = years[0];

    function renderYearMemories(year) {
        const diaries = memoryMap[year] || [];
        listEl.innerHTML = diaries.map(d => {
            const mood = moodMap[d.mood];
            const date = new Date(d.date);
            const dateStr = `${date.getFullYear()}年${date.getMonth()+1}月${date.getDate()}日`;
            const preview = d.content.length > 150 ? d.content.slice(0, 150) + '...' : d.content;
            const imagesHtml = (d.images && d.images.length)
                ? `<div class="diary-card-images">${d.images.map(src => `<img src="${src}" alt="" onclick="openImageLightbox('${src.replace(/'/g, "\\'")}'); event.stopPropagation();">`).join('')}</div>`
                : '';
            const tagsHtml = (d.tags && d.tags.length)
                ? `<div class="diary-card-tags">${d.tags.map(t => `<span class="diary-card-tag">${escapeHtml(t)}</span>`).join('')}</div>`
                : '';

            // 计算距今多少年
            const yearsAgo = thisYear - date.getFullYear();

            return `
            <div class="memory-card">
                <div class="memory-card-badge">📆 ${yearsAgo}年前</div>
                <div class="memory-card-header">
                    <span class="memory-card-mood">${mood ? mood.emoji : '📝'}</span>
                    <span class="memory-card-title">${escapeHtml(d.title)}</span>
                    <span class="memory-card-date">${dateStr}</span>
                </div>
                <p class="memory-card-content">${escapeHtml(preview)}</p>
                ${tagsHtml}
                ${imagesHtml}
                <div class="memory-card-footer">
                    <span class="memory-card-mood-label">${mood ? mood.label : ''}</span>
                    <button class="btn btn-small memory-view-btn" onclick="editDiary(${d.id})">📖 查看全文</button>
                </div>
            </div>`;
        }).join('');
    }

    renderYearMemories(selectedYear);

    // 年份切换事件
    yearTabsEl.querySelectorAll('.memory-year-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            yearTabsEl.querySelectorAll('.memory-year-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            selectedYear = btn.dataset.year;
            renderYearMemories(selectedYear);
        });
    });
}

// ==================== 情绪日历 ====================
let calYear, calMonth;

function renderCalendar(year, month) {
    if (year === undefined) {
        const now = new Date();
        calYear = now.getFullYear();
        calMonth = now.getMonth();
    } else {
        calYear = year;
        calMonth = month;
    }

    document.getElementById('calMonthLabel').textContent = `${calYear}年${calMonth + 1}月`;

    const grid = document.getElementById('calendarGrid');
    const legend = document.getElementById('calendarLegend');
    const today = new Date();
    const todayStr = today.toDateString();

    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const prevMonthDays = new Date(calYear, calMonth, 0).getDate();

    // 收集当月出现的情绪
    const usedMoods = new Set();
    for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(calYear, calMonth, d);
        const diary = getCurrentDiaries().find(di => new Date(di.date).toDateString() === date.toDateString());
        if (diary) usedMoods.add(diary.mood);
    }

    // 动态渲染图例：颜色圆点 + 名称 + emoji
    if (usedMoods.size > 0) {
        legend.innerHTML = Array.from(usedMoods).map(m => {
            const info = moodMap[m];
            return `<span class="legend-item"><span class="legend-color" style="background:${info.color}"></span>${info.label} ${info.emoji}</span>`;
        }).join('');
    } else {
        legend.innerHTML = '<span class="legend-empty">本月还没有日记哦～</span>';
    }

    // 周标签
    const weekLabels = ['日', '一', '二', '三', '四', '五', '六'];
    let html = weekLabels.map(w => `<div class="calendar-day-label">${w}</div>`).join('');

    // 上月填充
    for (let i = firstDay - 1; i >= 0; i--) {
        html += `<div class="calendar-day other-month">${prevMonthDays - i}</div>`;
    }

    // 本月日期
    for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(calYear, calMonth, d);
        const dateStr = date.toDateString();
        const diary = getCurrentDiaries().find(di => new Date(di.date).toDateString() === dateStr);

        let cls = 'calendar-day';
        if (dateStr === todayStr) cls += ' today';
        if (diary) cls += ' has-diary';
        const moodInfo = diary ? moodMap[diary.mood] : null;
        const moodEmoji = diary ? moodInfo.emoji : '';

        html += `<div class="${cls}" data-date="${date.toISOString()}" data-mood="${diary?.mood||''}" data-title="${diary ? escapeHtml(diary.title) : ''}">
            <span class="cal-day-num">${d}</span>
            ${moodEmoji ? `<span class="cal-day-mood">${moodEmoji}</span>` : ''}
        </div>`;
    }

    // 下月填充
    const remaining = 7 - ((firstDay + daysInMonth) % 7);
    if (remaining < 7) {
        for (let i = 1; i <= remaining; i++) {
            html += `<div class="calendar-day other-month">${i}</div>`;
        }
    }

    grid.innerHTML = html;

    // 悬停提示
    const tooltip = document.getElementById('calendarTooltip');
    grid.querySelectorAll('.calendar-day.has-diary').forEach(day => {
        day.addEventListener('mouseenter', (e) => {
            const mood = moodMap[day.dataset.mood];
            tooltip.style.display = 'block';
            tooltip.textContent = `${mood.emoji} ${mood.label} - ${day.dataset.title}`;
        });
        day.addEventListener('mousemove', (e) => {
            tooltip.style.left = (e.clientX + 14) + 'px';
            tooltip.style.top = (e.clientY - 30) + 'px';
        });
        day.addEventListener('mouseleave', () => { tooltip.style.display = 'none'; });
    });
}

document.getElementById('calPrevMonth').addEventListener('click', () => {
    calMonth--;
    if (calMonth < 0) { calMonth = 11; calYear--; }
    renderCalendar(calYear, calMonth);
});
document.getElementById('calNextMonth').addEventListener('click', () => {
    calMonth++;
    if (calMonth > 11) { calMonth = 0; calYear++; }
    renderCalendar(calYear, calMonth);
});

// ==================== 情绪分析 ====================
let moodChartInstance = null;
let moodPieInstance = null;
let weekChartInstance = null;
let radarChartInstance = null;
let wordChartInstance = null;
const scoreMap = { happy: 5, excited: 5, hopeful: 5, grateful: 5, moved: 4, calm: 3, confused: 2, tired: 2, bored: 1, anxious: 2, sad: 1, angry: 0 };

function renderStats() {
    const diaries = getCurrentDiaries();
    const now = new Date();

    // 统计数据
    document.getElementById('statTotal').textContent = diaries.length;
    const thisMonth = diaries.filter(d => {
        const dd = new Date(d.date);
        return dd.getMonth() === now.getMonth() && dd.getFullYear() === now.getFullYear();
    }).length;
    document.getElementById('statThisMonth').textContent = thisMonth;

    const streak = calculateStreak();
    document.getElementById('statStreak').textContent = streak;
    document.getElementById('sidebarStreak').textContent = streak;

    let totalWords = 0;
    diaries.forEach(d => { totalWords += d.content.length; });
    document.getElementById('statWords').textContent = totalWords;

    // ============ 图表1: 情绪变化趋势 ============
    const last30Days = [];
    for (let i = 29; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const dateStr = d.toDateString();
        const diary = diaries.find(di => new Date(di.date).toDateString() === dateStr);
        last30Days.push({
            label: `${d.getMonth()+1}/${d.getDate()}`,
            score: diary ? scoreMap[diary.mood] : null,
            mood: diary ? diary.mood : null
        });
    }

    const ctx1 = document.getElementById('moodChart');
    if (moodChartInstance) moodChartInstance.destroy();
    moodChartInstance = new Chart(ctx1, {
        type: 'line',
        data: {
            labels: last30Days.map(d => d.label),
            datasets: [{
                label: '情绪指数',
                data: last30Days.map(d => d.score),
                borderColor: '#e84393',
                backgroundColor: 'rgba(232,67,147,0.08)',
                fill: true,
                tension: 0.4,
                pointBackgroundColor: last30Days.map(d => d.mood ? moodMap[d.mood].color : '#ccc'),
                pointBorderColor: last30Days.map(d => d.mood ? moodMap[d.mood].color : '#ccc'),
                pointRadius: 3,
                pointHoverRadius: 5,
                spanGaps: true,
                borderWidth: 2,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: true, labels: { font: { size: 12 }, color: '#6b8a9e' } } },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 10 }, color: '#6b8a9e', maxTicksLimit: 10 } },
                y: { min: 0, max: 6, ticks: { stepSize: 1, font: { size: 11 }, color: '#6b8a9e' }, grid: { color: 'rgba(0,0,0,0.04)' } }
            }
        }
    });

    // ============ 图表2: 情绪占比饼图 ============
    const moodCount = {};
    diaries.forEach(d => { moodCount[d.mood] = (moodCount[d.mood] || 0) + 1; });

    const ctx2 = document.getElementById('moodPie');
    if (moodPieInstance) moodPieInstance.destroy();
    if (Object.keys(moodCount).length > 0) {
        moodPieInstance = new Chart(ctx2, {
            type: 'doughnut',
            data: {
                labels: Object.keys(moodCount).map(m => moodMap[m]?.label || m),
                datasets: [{
                    data: Object.values(moodCount),
                    backgroundColor: Object.keys(moodCount).map(m => moodMap[m]?.color || '#ccc'),
                    borderWidth: 2,
                    borderColor: '#fff',
                    hoverBorderWidth: 3,
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: true, position: 'bottom', labels: { font: { size: 11 }, padding: 12 } }
                }
            }
        });
    }

    // ============ 图表3: 每周写日记习惯 ============
    const weekLabels = [];
    const weekData = [];
    for (let w = 3; w >= 0; w--) {
        const weekStart = new Date(now);
        weekStart.setDate(weekStart.getDate() - weekStart.getDay() - w * 7);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekEnd.getDate() + 6);
        const count = diaries.filter(d => {
            const dd = new Date(d.date);
            return dd >= weekStart && dd <= weekEnd;
        }).length;
        weekLabels.push(`${weekStart.getMonth()+1}/${weekStart.getDate()}`);
        weekData.push(count);
    }

    const ctx3 = document.getElementById('weekChart');
    if (weekChartInstance) weekChartInstance.destroy();
    weekChartInstance = new Chart(ctx3, {
        type: 'bar',
        data: {
            labels: weekLabels,
            datasets: [{
                label: '日记篇数',
                data: weekData,
                backgroundColor: 'rgba(232,67,147,0.5)',
                borderRadius: 6,
                borderSkipped: false,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: true, labels: { font: { size: 11 }, color: '#6b8a9e' } } },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 11 }, color: '#6b8a9e' } },
                y: { beginAtZero: true, max: 7, ticks: { stepSize: 1, font: { size: 11 }, color: '#6b8a9e' }, grid: { color: 'rgba(0,0,0,0.04)' } }
            }
        }
    });

    // ============ 图表4: 情绪雷达图 ============
    const moodLabels = Object.keys(moodMap);
    const moodLabelNames = moodLabels.map(m => moodMap[m].label);
    const totalDays = diaries.length || 1;
    const moodDistribution = moodLabels.map(m => {
        const count = diaries.filter(d => d.mood === m).length;
        return Math.round((count / totalDays) * 100);
    });

    const ctx4 = document.getElementById('radarChart');
    if (radarChartInstance) radarChartInstance.destroy();
    radarChartInstance = new Chart(ctx4, {
        type: 'radar',
        data: {
            labels: moodLabelNames,
            datasets: [{
                label: '情绪分布 (%)',
                data: moodDistribution,
                backgroundColor: 'rgba(232,67,147,0.15)',
                borderColor: '#e84393',
                borderWidth: 2,
                pointBackgroundColor: '#e84393',
                pointBorderColor: '#fff',
                pointHoverRadius: 5,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { r: { beginAtZero: true, max: 100, ticks: { display: false } } }
        }
    });

    // ============ 热力图 ============
    renderMoodHeatmap(diaries, now);

    // ============ 图表5: 日记字数趋势 ============
    const wordLabels = [];
    const wordData = [];
    for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        const dateStr = d.toDateString();
        const diary = diaries.find(di => new Date(di.date).toDateString() === dateStr);
        wordLabels.push(`${d.getMonth()+1}/${d.getDate()}`);
        wordData.push(diary ? diary.content.length : 0);
    }

    const ctx5 = document.getElementById('wordChart');
    if (wordChartInstance) wordChartInstance.destroy();
    wordChartInstance = new Chart(ctx5, {
        type: 'bar',
        data: {
            labels: wordLabels,
            datasets: [{
                label: '字数',
                data: wordData,
                backgroundColor: 'rgba(108,92,231,0.5)',
                borderRadius: 6,
                borderSkipped: false,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: true, labels: { font: { size: 11 }, color: '#6b8a9e' } } },
            scales: {
                x: { grid: { display: false }, ticks: { font: { size: 11 }, color: '#6b8a9e' } },
                y: { beginAtZero: true, ticks: { font: { size: 11 }, color: '#6b8a9e' }, grid: { color: 'rgba(0,0,0,0.04)' } }
            }
        }
    });

    // 确保图表正确调整大小（处理从隐藏到显示的情况）
    setTimeout(() => {
        [moodChartInstance, moodPieInstance, weekChartInstance, radarChartInstance, wordChartInstance].forEach(c => {
            if (c && c.resize) c.resize();
        });
    }, 100);

}

// ============ 心情热力图 ============
function renderMoodHeatmap(diaries, now) {
    const container = document.getElementById('moodHeatmap');
    const year = now.getFullYear();
    const month = now.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDay = new Date(year, month, 1).getDay();
    const today = now.getDate();

    const weekLabels = ['日', '一', '二', '三', '四', '五', '六'];
    let html = weekLabels.map(w => `<div class="heatmap-label">${w}</div>`).join('');

    // 填充空白
    for (let i = 0; i < firstDay; i++) html += '<div class="heatmap-cell"></div>';

    for (let d = 1; d <= daysInMonth; d++) {
        const date = new Date(year, month, d);
        const dateStr = date.toDateString();
        const diary = diaries.find(di => new Date(di.date).toDateString() === dateStr);
        let style = '';
        let emoji = d;
        if (diary) {
            style = `background:${moodMap[diary.mood].color};`;
            emoji = moodMap[diary.mood].emoji;
        }
        const todayClass = d === today ? ' style="border:2px solid var(--primary);"' : '';
        html += `<div class="heatmap-cell${diary ? ' active' : ''}" style="${style}"${todayClass} title="${diary ? moodMap[diary.mood].label + ' - ' + escapeHtml(diary.title) : d + '日'}">${emoji}</div>`;
    }

    container.innerHTML = html;
}

function calculateStreak() {
    const allDiaries = getCurrentDiaries();
    if (allDiaries.length === 0) return 0;
    const dates = [...new Set(allDiaries.map(d => new Date(d.date).toDateString()))].sort().reverse();
    const today = new Date().toDateString();
    let streak = 0;
    const checkDate = new Date();

    // 检查今天或昨天是否有日记
    if (dates[0] !== today) {
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        if (dates[0] !== yesterday.toDateString()) return 0;
        checkDate.setDate(checkDate.getDate() - 1);
    }

    for (let i = 0; i < dates.length; i++) {
        if (dates[i] === checkDate.toDateString()) {
            streak++;
            checkDate.setDate(checkDate.getDate() - 1);
        } else {
            break;
        }
    }
    return streak;
}

function updateStreak() {
    const streak = calculateStreak();
    document.getElementById('sidebarStreak').textContent = streak;
    checkAchievements();
}

// ==================== 治愈空间 ====================
const quotes = [
    '生活明朗，万物可爱。',
    '今天的不开心就到此为止，明天依然光芒万丈。',
    '你值得被爱，不是因为完美，而是因为真实。',
    '慢慢来，会好的，你又不差。',
    '世界很大，风景很美，机会很多，不要困在阴影里。',
    '每个不曾起舞的日子，都是对生命的辜负。',
    '愿你成为自己的太阳，无需凭借谁的光。',
    '人生没有白走的路，每一步都算数。',
    '做颗星星，有棱有角，还会发光。',
    '与其在意别人的背弃和不善，不如经营自己的尊严和美好。',
    '你若盛开，蝴蝶自来。',
    '温柔半两，从容一生。',
    '心存感激，所遇皆温柔。',
    '保持热爱，奔赴山海。',
    '知足且坚定，温柔且上进。',
    '人生海海，山山而川，不过尔尔。',
    '无人问津的日子里，正是登峰造极的好时机。',
    '好事总会发生在下个转弯。',
    '别否定自己，你特别好，特别值得。',
    '熬过无人问津的日子，才能拥抱诗和远方。',
];

function initHealPage() {
    // 随机语录
    const refreshQuoteBtn = document.getElementById('refreshQuote');
    if (refreshQuoteBtn && !refreshQuoteBtn._bound) {
        refreshQuoteBtn._bound = true;
        refreshQuoteBtn.addEventListener('click', () => {
            const quote = quotes[Math.floor(Math.random() * quotes.length)];
            document.getElementById('quoteText').textContent = `"${quote}"`;
        });
    }
    // 初始加载
    if (document.getElementById('quoteText').textContent === '加载中...') {
        refreshQuoteBtn.click();
    }

    // Tab 切换
    initHealTabs();

    // 呼吸练习
    initBreathExercise();
    // 白噪音
    initWhiteNoise();
    // 切水果
    initFruitGame();
}

// Tab 切换逻辑
function initHealTabs() {
    const tabs = document.querySelectorAll('.heal-tab-btn');
    const panels = document.querySelectorAll('.heal-tab-panel');
    if (tabs.length === 0) return;

    tabs.forEach(tab => {
        if (tab._bound) return;
        tab._bound = true;
        tab.addEventListener('click', () => {
            const target = tab.dataset.healTab;
            // 切换 Tab 激活状态
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            // 切换面板
            panels.forEach(p => p.classList.remove('active'));
            const panel = document.getElementById('healPanel-' + target);
            if (panel) {
                panel.classList.add('active');
                // 切到切水果时重新绘制 Canvas 封面
                if (target === 'fruit') {
                    redrawFruitCover();
                }
            }
        });
    });
}

// 重新绘制切水果 Canvas 封面（当 Tab 切换时 Canvas 被重新渲染需要重绘）
function redrawFruitCover() {
    const canvas = document.getElementById('fruitCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const W = canvas.width || 500;
    const H = canvas.height || 380;
    // 只在非游戏运行状态下重绘封面
    if (window._fruitGameRunning) return;
    ctx.clearRect(0, 0, W, H);
    ctx.font = '60px "Segoe UI Emoji", "Apple Color Emoji", serif';
    ctx.textAlign = 'center';
    ctx.fillText('🍉', W/2 - 60, H/2 - 15);
    ctx.fillText('🍎', W/2 + 45, H/2 - 30);
    ctx.fillText('🍊', W/2 - 10, H/2 + 25);
    ctx.fillText('🍇', W/2 + 50, H/2 + 25);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#6b8a9e';
    ctx.fillText('点击下方按钮开始切水果吧！', W/2, H/2 + 70);
}

// 呼吸练习
let breathInterval = null;
let breathPhase = 0;

function initBreathExercise() {
    const circle = document.getElementById('breathCircle');
    const text = document.getElementById('breathText');
    const startBtn = document.getElementById('startBreath');
    const stopBtn = document.getElementById('stopBreath');

    const phases = [
        { text: '吸气', class: 'inhale', duration: 4000 },
        { text: '屏息', class: 'hold', duration: 7000 },
        { text: '呼气', class: 'exhale', duration: 8000 },
    ];

    function runBreath() {
        clearInterval(breathInterval);
        breathPhase = 0;

        function nextPhase() {
            const phase = phases[breathPhase];
            circle.className = 'breath-circle ' + phase.class;
            text.textContent = phase.text;

            breathInterval = setTimeout(() => {
                breathPhase = (breathPhase + 1) % 3;
                nextPhase();
            }, phase.duration);
        }

        nextPhase();
    }

    startBtn.addEventListener('click', () => {
        startBtn.disabled = true;
        stopBtn.disabled = false;
        runBreath();
    });

    stopBtn.addEventListener('click', () => {
        clearTimeout(breathInterval);
        circle.className = 'breath-circle';
        text.textContent = '准备';
        startBtn.disabled = false;
        stopBtn.disabled = true;
    });
}

// 白噪音
let currentSound = null;
let audioContext = null;
let noiseNode = null;
let gainNode = null;

function initWhiteNoise() {
    const soundCards = document.querySelectorAll('.sound-card');
    const stopBtn = document.getElementById('stopSound');
    const volumeSlider = document.getElementById('volumeSlider');
    const soundControls = document.getElementById('soundControls');
    const nowPlaying = document.getElementById('nowPlaying');

    // 生成白噪音/粉噪音
    function createNoise(type) {
        if (!audioContext) audioContext = new (window.AudioContext || window.webkitAudioContext)();
        if (noiseNode) { noiseNode.stop(); noiseNode.disconnect(); }

        const bufferSize = 2 * audioContext.sampleRate;
        const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
        const data = buffer.getChannelData(0);

        let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
        for (let i = 0; i < bufferSize; i++) {
            const white = Math.random() * 2 - 1;
            if (type === 'rain') {
                // 模拟雨声：高频过滤
                b0 = 0.99886 * b0 + white * 0.0555179;
                b1 = 0.99332 * b1 + white * 0.0750759;
                data[i] = b0 + b1 + white * 0.3;
            } else if (type === 'ocean') {
                // 海浪：低频振荡
                const t = i / audioContext.sampleRate;
                data[i] = white * 0.3 + Math.sin(t * 0.3) * 0.4;
            } else if (type === 'forest') {
                // 森林：中频 + 随机鸟鸣
                data[i] = white * 0.2 + (Math.random() < 0.003 ? Math.sin(i * 0.1) * 0.5 : 0);
            } else if (type === 'fire') {
                // 篝火：爆裂声
                data[i] = white * 0.3 + (Math.random() < 0.02 ? Math.random() * 0.7 : 0);
            }
        }

        noiseNode = audioContext.createBufferSource();
        noiseNode.buffer = buffer;
        noiseNode.loop = true;

        gainNode = audioContext.createGain();
        gainNode.gain.value = volumeSlider.value / 100;

        noiseNode.connect(gainNode);
        gainNode.connect(audioContext.destination);
        noiseNode.start();
    }

    soundCards.forEach(card => {
        card.addEventListener('click', () => {
            soundCards.forEach(c => c.classList.remove('playing'));
            card.classList.add('playing');
            currentSound = card.dataset.sound;
            createNoise(currentSound);
            soundControls.style.display = 'flex';
            const names = { rain: '🌧️ 雨声', ocean: '🌊 海浪', forest: '🌲 森林', fire: '🔥 篝火' };
            nowPlaying.textContent = names[currentSound];
        });
    });

    stopBtn.addEventListener('click', () => {
        if (noiseNode) { noiseNode.stop(); noiseNode.disconnect(); noiseNode = null; }
        soundCards.forEach(c => c.classList.remove('playing'));
        currentSound = null;
        soundControls.style.display = 'none';
    });

    volumeSlider.addEventListener('input', () => {
        if (gainNode) gainNode.gain.value = volumeSlider.value / 100;
    });
}

// ==================== 切水果解压小游戏 ====================
function initFruitGame() {
    const canvas = document.getElementById('fruitCanvas');
    const ctx = canvas.getContext('2d');
    const scoreEl = document.getElementById('fruitScore');
    const highEl = document.getElementById('fruitHigh');
    const timeEl = document.getElementById('fruitTime');
    const startBtn = document.getElementById('startFruit');

    const W = 500, H = 380;
    canvas.width = W; canvas.height = H;

    const fruits = ['🍎','🍊','🍋','🍉','🍇','🍓','🍑','🥝','🍒','🥭','🫐','🍌'];
    let objects = [];       // { x, y, vx, vy, emoji, size, cut }
    let particles = [];     // { x, y, vx, vy, color, life }
    let slashPoints = [];
    let isSlashing = false;
    let score = 0, timeLeft = 60, gameRunning = false, animId;
    let highScore = parseInt(localStorage.getItem('fruit_high') || '0');
    highEl.textContent = highScore;

    const GAME_DURATION = 60; // 一分钟一局

    function spawnFruit() {
        const emoji = fruits[Math.floor(Math.random() * fruits.length)];
        objects.push({
            x: 50 + Math.random() * (W - 100),
            y: H + 30,
            vx: (Math.random() - 0.5) * 4,
            vy: -(7 + Math.random() * 5),
            emoji,
            size: 30, // 加大水果
            cut: false
        });
    }

    function drawFruit(obj) {
        // 白色光晕背景，让水果更突出
        ctx.save();
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, obj.size * 1.05, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fill();
        // 外发光
        ctx.shadowColor = 'rgba(255,255,255,0.7)';
        ctx.shadowBlur = 10;
        ctx.font = `${obj.size * 2.2}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(obj.emoji, obj.x, obj.y);
        ctx.restore();
    }

    function endGame() {
        gameRunning = false;
        window._fruitGameRunning = false;
        cancelAnimationFrame(animId);
        if (score > highScore) {
            highScore = score;
            localStorage.setItem('fruit_high', highScore);
            highEl.textContent = highScore;
        }
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 30px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('⏰ 游戏结束！', W/2, H/2 - 15);
        ctx.font = '18px sans-serif';
        ctx.fillText(`最终得分: ${score}`, W/2, H/2 + 25);
        startBtn.textContent = '🔄 再来一局';
        startBtn.style.display = 'inline-block';
    }

    function gameLoop() {
        if (!gameRunning) return;
        ctx.clearRect(0, 0, W, H);

        // 绘制刀光轨迹
        if (slashPoints.length > 1) {
            ctx.beginPath();
            ctx.moveTo(slashPoints[0].x, slashPoints[0].y);
            for (let i = 1; i < slashPoints.length; i++) {
                ctx.lineTo(slashPoints[i].x, slashPoints[i].y);
            }
            ctx.strokeStyle = 'rgba(255,255,255,0.9)';
            ctx.lineWidth = 4; ctx.lineCap = 'round';
            ctx.shadowColor = 'rgba(255,200,100,0.8)';
            ctx.shadowBlur = 8; ctx.stroke();
            ctx.shadowBlur = 0;
        }

        // 检测切割 - 增大检测范围配合大号水果
        if (isSlashing && slashPoints.length > 1) {
            const p = slashPoints[slashPoints.length - 1];
            for (const obj of objects) {
                if (obj.cut) continue;
                const dx = obj.x - p.x, dy = obj.y - p.y;
                if (Math.sqrt(dx*dx + dy*dy) < obj.size + 12) {
                    obj.cut = true;
                    score++;
                    scoreEl.textContent = score;
                    // 汁液粒子 (更多更华丽)
                    const cols = ['#ff6b6b','#ffd93d','#ff922b','#e64980','#20c997','#845ef7','#339af0','#ff6b9d','#ffce54'];
                    for (let i = 0; i < 8; i++) {
                        particles.push({
                            x: obj.x, y: obj.y,
                            vx: (Math.random()-0.5)*8, vy: (Math.random()-0.5)*8-3,
                            color: cols[Math.floor(Math.random()*cols.length)],
                            life: 1
                        });
                    }
                }
            }
        }

        // 更新水果
        for (let i = objects.length-1; i >= 0; i--) {
            const obj = objects[i];
            obj.x += obj.vx;
            obj.y += obj.vy;
            obj.vy += 0.15; // gravity

            if (obj.y < -60 || obj.x < -60 || obj.x > W+60) {
                objects.splice(i, 1);
            }
        }

        // 更新粒子
        for (let i = particles.length-1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx; p.y += p.vy; p.vy += 0.1;
            p.life -= 0.03;
            if (p.life <= 0) particles.splice(i, 1);
        }

        // 绘制水果（带光晕）
        for (const obj of objects) {
            if (obj.cut) continue;
            drawFruit(obj);
        }

        // 绘制粒子
        for (const p of particles) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4*p.life, 0, Math.PI*2);
            const hex = p.color;
            const r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
            ctx.fillStyle = `rgba(${r},${g},${b},${p.life})`;
            ctx.fill();
        }

        // 倒计时提示 - 最后10秒闪烁警告
        if (timeLeft <= 10 && timeLeft > 0) {
            ctx.fillStyle = timeLeft % 2 === 0 ? 'rgba(255,80,80,0.15)' : 'rgba(255,150,50,0.1)';
            ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = '#ff4444';
            ctx.font = 'bold 20px sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`⚠ ${timeLeft}s`, W/2, 30);
        }

        animId = requestAnimationFrame(gameLoop);
    }

    function startGame() {
        objects = []; particles = []; slashPoints = [];
        score = 0; timeLeft = GAME_DURATION; gameRunning = true;
        window._fruitGameRunning = true;
        scoreEl.textContent = '0'; timeEl.textContent = GAME_DURATION;
        startBtn.style.display = 'none';
        ctx.clearRect(0, 0, W, H);
        animId = requestAnimationFrame(gameLoop);
    }

    // 倒计时定时器
    let countdownTimer;
    function startCountdown() {
        clearInterval(countdownTimer);
        countdownTimer = setInterval(() => {
            if (!gameRunning) { clearInterval(countdownTimer); return; }
            timeLeft--;
            timeEl.textContent = timeLeft;
            // 最后10秒变红
            if (timeLeft <= 10) timeEl.style.color = '#ff4444';
            if (timeLeft <= 0) {
                clearInterval(countdownTimer);
                timeEl.style.color = '';
                endGame();
            }
        }, 1000);
    }

    // 定时生成水果
    let spawnTimer;
    function startSpawning() {
        clearInterval(spawnTimer);
        spawnTimer = setInterval(() => {
            if (!gameRunning) { clearInterval(spawnTimer); return; }
            spawnFruit();
            // 随着时间推移，水果生成更多
            const extraChance = Math.min(0.6, (GAME_DURATION - timeLeft) / GAME_DURATION * 0.6);
            if (Math.random() < 0.3 + extraChance) spawnFruit();
        }, 550);
        startGame();
        startCountdown();
    }

    // 鼠标事件
    canvas.addEventListener('mousedown', (e) => {
        if (!gameRunning) return;
        isSlashing = true;
        const rect = canvas.getBoundingClientRect();
        const scaleX = W / rect.width, scaleY = H / rect.height;
        slashPoints = [{ x: (e.clientX-rect.left)*scaleX, y: (e.clientY-rect.top)*scaleY }];
    });
    canvas.addEventListener('mousemove', (e) => {
        if (!isSlashing) return;
        const rect = canvas.getBoundingClientRect();
        const scaleX = W / rect.width, scaleY = H / rect.height;
        slashPoints.push({ x: (e.clientX-rect.left)*scaleX, y: (e.clientY-rect.top)*scaleY });
        if (slashPoints.length > 12) slashPoints.shift();
    });
    canvas.addEventListener('mouseup', () => { isSlashing = false; slashPoints = []; });
    canvas.addEventListener('mouseleave', () => { isSlashing = false; slashPoints = []; });

    // 触摸事件
    canvas.addEventListener('touchstart', (e) => {
        e.preventDefault();
        if (!gameRunning) return;
        isSlashing = true;
        const rect = canvas.getBoundingClientRect();
        const scaleX = W / rect.width, scaleY = H / rect.height;
        const t = e.touches[0];
        slashPoints = [{ x: (t.clientX-rect.left)*scaleX, y: (t.clientY-rect.top)*scaleY }];
    });
    canvas.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (!isSlashing) return;
        const rect = canvas.getBoundingClientRect();
        const scaleX = W / rect.width, scaleY = H / rect.height;
        const t = e.touches[0];
        slashPoints.push({ x: (t.clientX-rect.left)*scaleX, y: (t.clientY-rect.top)*scaleY });
        if (slashPoints.length > 12) slashPoints.shift();
    });
    canvas.addEventListener('touchend', (e) => {
        e.preventDefault();
        isSlashing = false; slashPoints = [];
    });

    startBtn.addEventListener('click', () => {
        timeEl.style.color = '';
        startBtn.textContent = '⏳ 游戏中...';
        startSpawning();
    });

    // 初始绘制封面
    ctx.font = '60px "Segoe UI Emoji", "Apple Color Emoji", serif'; ctx.textAlign = 'center';
    ctx.fillText('🍉', W/2 - 60, H/2 - 15);
    ctx.fillText('🍎', W/2 + 45, H/2 - 30);
    ctx.fillText('🍊', W/2 - 10, H/2 + 25);
    ctx.fillText('🍇', W/2 + 50, H/2 + 25);
    ctx.font = '15px sans-serif';
    ctx.fillStyle = '#6b8a9e';
    ctx.fillText('点击下方按钮开始切水果吧！', W/2, H/2 + 70);
}

// ==================== 匿名树洞 ====================
function initTreehole() {
    // Tab切换
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            document.querySelectorAll('.treehole-tab').forEach(t => t.classList.remove('active'));
            document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
            if (btn.dataset.tab === 'mine') renderMyTreeholes();
        });
    });

    // 投递心事
    document.getElementById('sendTreehole').addEventListener('click', () => {
        const content = document.getElementById('treeholeContent').value.trim();
        if (!content) { alert('请写下你想说的话'); return; }

        appData.treeholes.push({
            id: Date.now(),
            content,
            date: new Date().toISOString(),
            replies: []
        });
        saveData(appData);
        document.getElementById('treeholeContent').value = '';
        alert('心事已匿名投递到树洞中 🌳');
    });

    // 捞漂流瓶
    let currentBottle = null;
    document.getElementById('fetchBottle').addEventListener('click', () => {
        const unreplied = appData.treeholes.filter(t => !t.fetched);
        if (unreplied.length === 0) {
            // 重置
            appData.treeholes.forEach(t => t.fetched = false);
        }
        const available = appData.treeholes.filter(t => !t.fetched);
        if (available.length === 0) {
            alert('海面上暂时没有漂流瓶了，过一会儿再来吧～');
            return;
        }

        currentBottle = available[Math.floor(Math.random() * available.length)];
        currentBottle.fetched = true;
        saveData(appData);

        document.getElementById('driftBottle').style.display = 'none';
        document.getElementById('bottleContent').style.display = 'block';
        document.getElementById('replyBox').style.display = 'none';
        document.getElementById('bottleText').textContent = currentBottle.content;
        const date = new Date(currentBottle.date);
        document.getElementById('bottleTime').textContent = `漂流瓶来自 ${date.getFullYear()}/${date.getMonth()+1}/${date.getDate()}`;
    });

    document.getElementById('throwBottle').addEventListener('click', () => {
        currentBottle = null;
        document.getElementById('driftBottle').style.display = 'block';
        document.getElementById('bottleContent').style.display = 'none';
        document.getElementById('replyBox').style.display = 'none';
    });

    document.getElementById('replyBottle').addEventListener('click', () => {
        document.getElementById('replyBox').style.display = 'block';
    });

    document.getElementById('sendReply').addEventListener('click', () => {
        const reply = document.getElementById('replyContent').value.trim();
        if (!reply) { alert('请输入回复内容'); return; }
        if (!currentBottle) return;

        const bottle = appData.treeholes.find(t => t.id === currentBottle.id);
        if (bottle) {
            bottle.replies.push({ content: reply, date: new Date().toISOString() });
        }
        saveData(appData);

        document.getElementById('replyContent').value = '';
        document.getElementById('replyBox').style.display = 'none';
        alert('回复已送出 💌');
    });
}

function renderMyTreeholes() {
    const container = document.getElementById('myTreeholes');
    const mine = appData.treeholes.slice().reverse();

    if (mine.length === 0) {
        container.innerHTML = '<div class="empty-state"><p>还没有投递过心事哦～</p></div>';
        return;
    }

    container.innerHTML = mine.map(t => {
        const date = new Date(t.date);
        return `
        <div class="treehole-card">
            <p style="line-height:1.8;">${escapeHtml(t.content)}</p>
            <p style="color:var(--text-secondary);font-size:12px;margin-top:8px;">
                ${date.getFullYear()}/${date.getMonth()+1}/${date.getDate()}
            </p>
            ${t.replies.length > 0 ? t.replies.map(r => `
                <div class="reply-text">
                    💌 ${escapeHtml(r.content)}
                    <br><small>${new Date(r.date).toLocaleDateString()}</small>
                </div>
            `).join('') : ''}
        </div>`;
    }).join('');
}

// ==================== 成就系统 ====================
// 获取所有日记本中的全部日记（用于成就统计）
function getAllDiaries() {
    const all = [];
    appData.notebooks.forEach(nb => {
        if (nb.diaries) all.push(...nb.diaries);
    });
    return all;
}

const achievements = [
    { id: 'first_diary', icon: '📝', name: '初次记录', desc: '写下第一篇日记', check: () => getAllDiaries().length >= 1 },
    { id: 'ten_diaries', icon: '📚', name: '日记达人', desc: '累计写满10篇日记', check: () => getAllDiaries().length >= 10 },
    { id: 'thirty_diaries', icon: '📖', name: '日记大师', desc: '累计写满30篇日记', check: () => getAllDiaries().length >= 30 },
    { id: 'streak_3', icon: '🔥', name: '三天连续', desc: '连续打卡3天', check: () => calculateStreak() >= 3 },
    { id: 'streak_7', icon: '⭐', name: '周冠军', desc: '连续打卡7天', check: () => calculateStreak() >= 7 },
    { id: 'streak_14', icon: '🌟', name: '两周坚持', desc: '连续打卡14天', check: () => calculateStreak() >= 14 },
    { id: 'streak_30', icon: '👑', name: '月度王者', desc: '连续打卡30天', check: () => calculateStreak() >= 30 },
    { id: 'all_moods', icon: '🎨', name: '情绪万花筒', desc: '使用过所有12种心情', check: () => {
        const moods = new Set(getAllDiaries().map(d => d.mood));
        return moods.size >= 12;
    }},
    { id: 'first_treehole', icon: '🕊️', name: '勇敢倾诉', desc: '第一次投递树洞', check: () => appData.treeholes.length >= 1 },
    { id: 'five_treeholes', icon: '🌳', name: '树洞常客', desc: '投递了5次树洞', check: () => appData.treeholes.length >= 5 },
    { id: 'breath_master', icon: '🧘', name: '冥想新手', desc: '完成一次呼吸练习', check: () => appData.achievements.breath_done },
];

function checkAchievements() {
    achievements.forEach(a => {
        if (!appData.achievements[a.id] && a.check()) {
            appData.achievements[a.id] = true;
            saveData(appData);
            showAchievementToast(a);
        }
    });
    renderAchievements();
}

function showAchievementToast(a) {
    const toast = document.createElement('div');
    toast.style.cssText = `
        position:fixed; top:20px; right:20px; z-index:9999;
        background:var(--bg-card); padding:16px 20px; border-radius:12px;
        box-shadow:0 8px 30px rgba(0,0,0,0.15); display:flex; align-items:center;
        gap:12px; animation: fadeIn 0.5s ease; font-size:14px;
        border-left:4px solid #ffd700;
    `;
    toast.innerHTML = `<span style="font-size:30px;">${a.icon}</span><div><strong>🏆 成就解锁！</strong><br>${a.name} - ${a.desc}</div>`;
    document.body.appendChild(toast);
    setTimeout(() => { toast.style.opacity = '0'; toast.style.transition = 'opacity 0.5s'; setTimeout(() => toast.remove(), 500); }, 3000);
}

function renderAchievements() {
    const grid = document.getElementById('achievementsGrid');
    if (!grid) return;
    grid.innerHTML = achievements.map(a => {
        const unlocked = appData.achievements[a.id];
        return `
        <div class="achievement-card ${unlocked ? 'unlocked' : 'locked'}">
            <div class="achievement-icon">${unlocked ? a.icon : '🔒'}</div>
            <div class="achievement-name">${a.name}</div>
            <div class="achievement-desc">${a.desc}</div>
        </div>`;
    }).join('');
}

// ==================== 个人资料 ====================
function renderProfile() {
    const sidebarAvatarImg = document.getElementById('sidebarAvatarImg');
    const sidebarAvatarPlaceholder = document.querySelector('#sidebarAvatar .sidebar-avatar-placeholder');
    const sidebarNickname = document.getElementById('sidebarNickname');
    const avatarPreviewImg = document.getElementById('avatarPreviewImg');
    const avatarPreviewPlaceholder = document.querySelector('#avatarPreview .avatar-placeholder');
    const nicknameInput = document.getElementById('nicknameInput');

    // 头像
    if (settings.avatar) {
        sidebarAvatarImg.src = settings.avatar;
        sidebarAvatarImg.style.display = 'block';
        sidebarAvatarPlaceholder.style.display = 'none';
        if (avatarPreviewImg) {
            avatarPreviewImg.src = settings.avatar;
            avatarPreviewImg.style.display = 'block';
            avatarPreviewPlaceholder.style.display = 'none';
        }
    } else {
        sidebarAvatarImg.src = '';
        sidebarAvatarImg.style.display = 'none';
        sidebarAvatarPlaceholder.style.display = 'flex';
        if (avatarPreviewImg) {
            avatarPreviewImg.src = '';
            avatarPreviewImg.style.display = 'none';
            avatarPreviewPlaceholder.style.display = 'flex';
        }
    }

    // 昵称
    const name = settings.nickname || '日记主人';
    sidebarNickname.textContent = name;
    if (nicknameInput) nicknameInput.value = settings.nickname || '';
}

function initProfileEditor() {
    const avatarInput = document.getElementById('avatarInput');
    const resetAvatarBtn = document.getElementById('resetAvatar');
    const nicknameInput = document.getElementById('nicknameInput');
    const saveNicknameBtn = document.getElementById('saveNickname');

    renderProfile();

    // 上传头像
    avatarInput.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file || !file.type.startsWith('image/')) return;

        const reader = new FileReader();
        reader.onload = (ev) => {
            // 压缩大图
            const img = new Image();
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const maxSize = 200;
                let w = img.width, h = img.height;
                if (w > h) { if (w > maxSize) { h = h * maxSize / w; w = maxSize; } }
                else { if (h > maxSize) { w = w * maxSize / h; h = maxSize; } }
                canvas.width = w; canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                settings.avatar = canvas.toDataURL('image/jpeg', 0.8);
                saveSettings(settings);
                renderProfile();
                avatarInput.value = '';
            };
            img.src = ev.target.result;
        };
        reader.readAsDataURL(file);
    });

    // 重置头像
    resetAvatarBtn.addEventListener('click', () => {
        settings.avatar = '';
        saveSettings(settings);
        renderProfile();
    });

    // 保存昵称
    saveNicknameBtn.addEventListener('click', () => {
        const name = nicknameInput.value.trim();
        if (!name) { alert('请输入昵称'); return; }
        settings.nickname = name;
        saveSettings(settings);
        renderProfile();
    });

    nicknameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') saveNicknameBtn.click();
    });
}

// ==================== 设置 ====================
function initSettings() {
    // 初始化个人资料
    initProfileEditor();

    // 主题切换
    applyTheme(settings.theme);
    document.querySelectorAll('.theme-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.theme === settings.theme);
        btn.addEventListener('click', () => {
            document.querySelectorAll('.theme-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            settings.theme = btn.dataset.theme;
            saveSettings(settings);
            applyTheme(settings.theme);
        });
    });

    // 字体大小
    const fontSizeSlider = document.getElementById('fontSizeSlider');
    const fontSizeLabel = document.getElementById('fontSizeLabel');
    fontSizeSlider.value = settings.fontSize;
    fontSizeLabel.textContent = settings.fontSize + 'px';
    document.documentElement.style.fontSize = settings.fontSize + 'px';

    fontSizeSlider.addEventListener('input', () => {
        settings.fontSize = parseInt(fontSizeSlider.value);
        fontSizeLabel.textContent = settings.fontSize + 'px';
        document.documentElement.style.fontSize = settings.fontSize + 'px';
        saveSettings(settings);
    });

    // 隐私锁
    const privacyLock = document.getElementById('privacyLock');
    privacyLock.checked = settings.privacyLock;
    privacyLock.addEventListener('change', () => {
        settings.privacyLock = privacyLock.checked;
        saveSettings(settings);
    });

    // 修改密码
    document.getElementById('changePasswordBtn').addEventListener('click', () => {
        const newPwd = document.getElementById('newPassword').value.trim();
        if (!/^\d{6}$/.test(newPwd)) {
            alert('请输入6位数字密码');
            return;
        }
        settings.password = newPwd;
        saveSettings(settings);
        document.getElementById('newPassword').value = '';
        alert('密码修改成功！');
    });

    // 导出PDF
    document.getElementById('exportPDF').addEventListener('click', exportToPDF);

    // 数据备份
    document.getElementById('exportData').addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(appData, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `心情日记备份_${new Date().toISOString().slice(0,10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
    });

    // 数据恢复
    document.getElementById('importData').addEventListener('click', () => {
        document.getElementById('importFile').click();
    });
    document.getElementById('importFile').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            try {
                const data = JSON.parse(ev.target.result);
                // 兼容新旧格式
                const isValidNew = data.notebooks && data.treeholes !== undefined;
                const isValidOld = data.diaries && data.treeholes;
                if (isValidNew || isValidOld) {
                    if (confirm('恢复数据将覆盖当前数据，确定继续？')) {
                        if (isValidOld && !isValidNew) {
                            // 迁移旧数据
                            data.notebooks = [{ ...DEFAULT_NOTEBOOKS[0], diaries: data.diaries, createdAt: new Date().toISOString() }];
                            data.currentNotebookId = DEFAULT_NOTEBOOKS[0].id;
                            delete data.diaries;
                        }
                        appData = data;
                        saveData(appData);
                        alert('数据恢复成功！');
                        location.reload();
                    }
                } else {
                    alert('无效的备份文件');
                }
            } catch { alert('文件格式错误'); }
        };
        reader.readAsText(file);
    });

    // 清空数据
    document.getElementById('clearData').addEventListener('click', () => {
        if (confirm('⚠️ 确定清空所有数据吗？此操作不可恢复！')) {
            if (confirm('再次确认：真的要删除所有日记和树洞数据吗？')) {
                appData = { notebooks: [], currentNotebookId: null, treeholes: [], achievements: {} };
                saveData(appData);
                alert('数据已清空');
                location.reload();
            }
        }
    });
}

function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
}

// PDF导出
function exportToPDF() {
    const now = new Date();
    const thisMonth = getCurrentDiaries().filter(d => {
        const dd = new Date(d.date);
        return dd.getMonth() === now.getMonth() && dd.getFullYear() === now.getFullYear();
    });

    if (thisMonth.length === 0) {
        alert('本月还没有日记，无法导出');
        return;
    }

    // 生成打印友好的HTML
    let html = `
    <!DOCTYPE html><html><head><meta charset="UTF-8">
    <title>心情日记 - ${now.getFullYear()}年${now.getMonth()+1}月</title>
    <style>
        body { font-family: 'PingFang SC','Microsoft YaHei',sans-serif; max-width:800px; margin:0 auto; padding:40px; color:#333; }
        h1 { text-align:center; color:#6c5ce7; margin-bottom:8px; }
        .subtitle { text-align:center; color:#999; margin-bottom:30px; font-size:14px; }
        .diary-entry { border-bottom:1px solid #eee; padding:20px 0; page-break-inside:avoid; }
        .diary-header { display:flex; align-items:center; gap:10px; margin-bottom:10px; }
        .diary-mood { font-size:28px; }
        .diary-title { font-size:18px; font-weight:bold; }
        .diary-date { color:#999; font-size:13px; }
        .diary-content { line-height:2; white-space:pre-wrap; margin-top:10px; }
        @media print { body { padding:20px; } }
    </style></head><body>
    <h1>🌈 心情日记</h1>
    <p class="subtitle">${now.getFullYear()}年${now.getMonth()+1}月 · 共${thisMonth.length}篇</p>
    `;

    thisMonth.sort((a,b) => new Date(a.date) - new Date(b.date)).forEach(d => {
        const mood = moodMap[d.mood];
        const date = new Date(d.date);
        html += `
        <div class="diary-entry">
            <div class="diary-header">
                <span class="diary-mood">${mood.emoji}</span>
                <span class="diary-title">${escapeHtml(d.title)}</span>
            </div>
            <div class="diary-date">${date.getFullYear()}/${date.getMonth()+1}/${date.getDate()} · ${mood.label}</div>
            <div class="diary-content">${escapeHtml(d.content)}</div>
        </div>`;
    });

    html += '</body></html>';

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (win) {
        win.onload = () => { win.print(); };
    }
}

// ==================== 日记本管理 ====================
function switchNotebook(notebookId) {
    appData.currentNotebookId = notebookId;
    saveData(appData);
    renderNotebookSwitcher();
    renderDiaryList();
    renderCalendar();
    updateStreak();
    // 清空写日记页面的输入
    const diaryTitle = document.getElementById('diaryTitle');
    const diaryContent = document.getElementById('diaryContent');
    if (diaryTitle) diaryTitle.value = '';
    if (diaryContent) diaryContent.value = '';
    // 如果当前在统计页，刷新统计
    if (document.getElementById('page-stats').classList.contains('active')) {
        renderStats();
    }
    // 如果当前在日历页，刷新日历
    if (document.getElementById('page-calendar').classList.contains('active')) {
        renderCalendar();
    }
    // 显示切换提示
    const nb = getCurrentNotebook();
    if (nb) {
        const hint = document.getElementById('autoSaveHint');
        if (hint) {
            hint.textContent = `📔 已切换到「${nb.name}」`;
            hint.classList.add('show');
            setTimeout(() => hint.classList.remove('show'), 2000);
        }
    }
}

function createNotebook(name, icon, color) {
    const newNb = {
        id: 'nb_' + Date.now(),
        name: name,
        icon: icon || '📔',
        color: color || '#4a90d9',
        diaries: [],
        createdAt: new Date().toISOString()
    };
    appData.notebooks.push(newNb);
    saveData(appData);
    return newNb;
}

function deleteNotebook(notebookId) {
    const nb = appData.notebooks.find(n => n.id === notebookId);
    if (!nb) return;
    if (appData.notebooks.length <= 1) {
        alert('至少保留一个日记本哦~');
        return;
    }
    const diaryCount = (nb.diaries || []).length;
    const confirmMsg = diaryCount > 0
        ? `确定删除「${nb.name}」吗？其中有 ${diaryCount} 篇日记将被永久删除！`
        : `确定删除「${nb.name}」吗？`;
    if (!confirm(confirmMsg)) return;

    appData.notebooks = appData.notebooks.filter(n => n.id !== notebookId);
    if (appData.currentNotebookId === notebookId) {
        appData.currentNotebookId = appData.notebooks[0].id;
    }
    saveData(appData);
    renderNotebookSwitcher();
    renderDiaryList();
    renderCalendar();
    updateStreak();
}

function renameNotebook(notebookId, newName) {
    const nb = appData.notebooks.find(n => n.id === notebookId);
    if (!nb || !newName.trim()) return;
    nb.name = newName.trim();
    saveData(appData);
    renderNotebookSwitcher();
}

function editNotebookIcon(notebookId, newIcon) {
    const nb = appData.notebooks.find(n => n.id === notebookId);
    if (!nb) return;
    nb.icon = newIcon;
    saveData(appData);
    renderNotebookSwitcher();
}

function renderNotebookSwitcher() {
    const container = document.getElementById('notebookSwitcher');
    if (!container) return;

    const currentNb = getCurrentNotebook();
    const notebooks = appData.notebooks;

    // 更新侧边栏底部当前日记本信息
    const footerNb = document.getElementById('sidebarCurrentNb');
    if (footerNb && currentNb) {
        footerNb.textContent = `${currentNb.icon} 当前：${currentNb.name}`;
    }

    // 更新页面标题中的日记本标签
    const listLabel = document.getElementById('listNotebookLabel');
    const statsLabel = document.getElementById('statsNotebookLabel');
    const nbLabel = currentNb ? `${currentNb.icon} ${currentNb.name}` : '';
    if (listLabel) listLabel.textContent = nbLabel;
    if (statsLabel) statsLabel.textContent = nbLabel;

    container.innerHTML = `
        <div class="nb-switcher-label">📚 我的日记本</div>
        <div class="nb-list">
            ${notebooks.map(nb => `
                <div class="nb-item ${nb.id === appData.currentNotebookId ? 'active' : ''}"
                     data-nb-id="${nb.id}"
                     title="${nb.name}（${(nb.diaries || []).length}篇）">
                    <span class="nb-icon">${nb.icon}</span>
                    <span class="nb-name">${escapeHtml(nb.name)}</span>
                    <span class="nb-count">${(nb.diaries || []).length}</span>
                    ${notebooks.length > 1 ? `<span class="nb-delete" data-nb-id="${nb.id}" title="删除日记本">×</span>` : ''}
                </div>
            `).join('')}
        </div>
        <button class="nb-add-btn" id="nbAddBtn">＋ 新建日记本</button>
    `;

    // 点击切换日记本
    container.querySelectorAll('.nb-item').forEach(item => {
        item.addEventListener('click', (e) => {
            if (e.target.classList.contains('nb-delete')) return;
            const nbId = item.dataset.nbId;
            if (nbId !== appData.currentNotebookId) {
                switchNotebook(nbId);
            }
            // 点击后自动跳转到日记列表页，让用户看到内容
            switchPage('list');
        });
    });

    // 删除日记本
    container.querySelectorAll('.nb-delete').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteNotebook(btn.dataset.nbId);
        });
    });

    // 新建日记本按钮
    const addBtn = document.getElementById('nbAddBtn');
    if (addBtn) {
        addBtn.addEventListener('click', showCreateNotebookDialog);
    }
}

function showCreateNotebookDialog() {
    // 创建模态对话框
    const overlay = document.createElement('div');
    overlay.className = 'nb-modal-overlay';
    overlay.innerHTML = `
        <div class="nb-modal">
            <h3>📔 新建日记本</h3>
            <div class="nb-form">
                <label>日记本名称</label>
                <input type="text" id="nbNameInput" placeholder="如：生活日记、工作日志..." maxlength="12" value="">
                <label>选择图标</label>
                <div class="nb-icon-picker" id="nbIconPicker">
                    ${['📔','📓','📒','📕','📗','📘','📙','💼','✈️','🎓','🏠','💕','🌿','🎵','🍰','🐱','🌟','🌈','🎮','🏃'].map(icon =>
                        `<span class="nb-icon-option" data-icon="${icon}">${icon}</span>`
                    ).join('')}
                </div>
                <div class="nb-form-actions">
                    <button class="btn btn-secondary" id="nbCancelBtn">取消</button>
                    <button class="btn btn-primary" id="nbConfirmBtn">创建</button>
                </div>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);

    let selectedIcon = '📔';

    // 图标选择
    overlay.querySelectorAll('.nb-icon-option').forEach(opt => {
        opt.addEventListener('click', () => {
            overlay.querySelectorAll('.nb-icon-option').forEach(o => o.classList.remove('selected'));
            opt.classList.add('selected');
            selectedIcon = opt.dataset.icon;
        });
    });
    // 默认选中第一个
    const firstIcon = overlay.querySelector('.nb-icon-option');
    if (firstIcon) firstIcon.classList.add('selected');

    // 关闭
    overlay.querySelector('#nbCancelBtn').addEventListener('click', () => overlay.remove());
    overlay.addEventListener('click', (e) => { if (e.target === overlay) overlay.remove(); });

    // 确认创建
    overlay.querySelector('#nbConfirmBtn').addEventListener('click', () => {
        const name = overlay.querySelector('#nbNameInput').value.trim();
        if (!name) { alert('请输入日记本名称'); return; }
        createNotebook(name, selectedIcon);
        renderNotebookSwitcher();
        overlay.remove();
    });

    // 回车创建
    overlay.querySelector('#nbNameInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') overlay.querySelector('#nbConfirmBtn').click();
    });

    // 自动聚焦
    setTimeout(() => overlay.querySelector('#nbNameInput').focus(), 100);
}

// 右键菜单重命名日记本
function initNotebookContextMenu() {
    const container = document.getElementById('notebookSwitcher');
    if (!container) return;

    container.addEventListener('contextmenu', (e) => {
        const nbItem = e.target.closest('.nb-item');
        if (!nbItem) return;
        e.preventDefault();

        const nbId = nbItem.dataset.nbId;
        const nb = appData.notebooks.find(n => n.id === nbId);
        if (!nb) return;

        const newName = prompt('重命名日记本：', nb.name);
        if (newName && newName.trim() && newName.trim() !== nb.name) {
            renameNotebook(nbId, newName);
        }
    });

    // 双击编辑图标
    container.addEventListener('dblclick', (e) => {
        const nbIcon = e.target.closest('.nb-icon');
        if (!nbIcon) return;
        const nbItem = nbIcon.closest('.nb-item');
        if (!nbItem) return;

        const nbId = nbItem.dataset.nbId;
        const nb = appData.notebooks.find(n => n.id === nbId);
        if (!nb) return;

        const icons = ['📔','📓','📒','📕','📗','📘','📙','💼','✈️','🎓','🏠','💕','🌿','🎵','🍰','🐱','🌟','🌈','🎮','🏃'];
        const currentIdx = icons.indexOf(nb.icon);
        const nextIcon = icons[(currentIdx + 1) % icons.length];
        editNotebookIcon(nbId, nextIcon);
    });
}

// ==================== 初始化 ====================
function init() {
    initImageLightbox();
    initOCR();
    initWelcome();
    initNavigation();
    initDiaryPage();
    initTreehole();
    initSettings();
    renderNotebookSwitcher();
    initNotebookContextMenu();
    renderDiaryList();
    renderCalendar();
    renderAchievements();
    updateStreak();
    checkAchievements();
    initPWAInstall();
}

// ==================== PWA 安装提示 ====================
function initPWAInstall() {
    let deferredPrompt = null;

    // 监听 beforeinstallprompt 事件（Chrome/Edge 触发）
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredPrompt = e;

        // 如果已安装为 PWA（standalone 模式），不显示提示
        if (window.matchMedia('(display-mode: standalone)').matches) return;

        // 延迟 5 秒后显示安装提示横幅
        setTimeout(() => {
            showInstallBanner();
        }, 5000);
    });

    // 检测是否已安装
    window.addEventListener('appinstalled', () => {
        deferredPrompt = null;
        const banner = document.getElementById('pwaInstallBanner');
        if (banner) banner.remove();
        console.log('[PWA] 应用已安装');
    });

    function showInstallBanner() {
        if (!deferredPrompt) return;
        if (document.getElementById('pwaInstallBanner')) return;

        const banner = document.createElement('div');
        banner.id = 'pwaInstallBanner';
        banner.className = 'pwa-install-banner';
        banner.innerHTML = `
            <div class="pwa-banner-icon">📱</div>
            <div class="pwa-banner-text">
                <strong>添加到主屏幕</strong>
                <span>像 App 一样使用，断网也能写日记</span>
            </div>
            <button class="pwa-banner-btn" id="pwaInstallBtn">安装</button>
            <button class="pwa-banner-close" id="pwaDismissBtn">×</button>
        `;
        document.body.appendChild(banner);

        // 入场动画
        requestAnimationFrame(() => {
            banner.classList.add('show');
        });

        document.getElementById('pwaInstallBtn').addEventListener('click', async () => {
            if (!deferredPrompt) return;
            deferredPrompt.prompt();
            const { outcome } = await deferredPrompt.userChoice;
            console.log('[PWA] 用户选择:', outcome);
            deferredPrompt = null;
            banner.remove();
        });

        document.getElementById('pwaDismissBtn').addEventListener('click', () => {
            banner.classList.remove('show');
            setTimeout(() => banner.remove(), 300);
        });
    }
}

document.addEventListener('DOMContentLoaded', init);
