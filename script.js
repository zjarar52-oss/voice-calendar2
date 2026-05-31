// ==================== 状态管理 ====================
const state = {
    events: [],
    calendarMonth: new Date().getMonth(),
    calendarYear: new Date().getFullYear(),
    selectedDate: new Date(),
    voiceState: 'idle' // idle, listening, processing
};

// ==================== DOM 元素 ====================
const $ = id => document.getElementById(id);

// ==================== 初始化 ====================
function init() {
    loadEvents();
    renderCurrentDate();
    renderCalendar();
    renderEvents();
    bindEvents();
    checkSpeechSupport();
}

// ==================== 检查语音支持 ====================
function checkSpeechSupport() {
    const isSupported = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
    const isSecure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    
    if (!isSupported) {
        $('voiceStatus').textContent = '浏览器不支持语音识别';
        $('voiceBtn').style.opacity = '0.5';
        $('voiceBtn').style.pointerEvents = 'none';
        return false;
    }
    
    if (!isSecure && location.protocol === 'file:') {
        $('voiceStatus').textContent = '请用本地服务器打开';
        showToast('语音识别需要 HTTP/HTTPS 协议', 'warning');
        return false;
    }
    
    return true;
}

// ==================== 事件绑定 ====================
function bindEvents() {
    // 日历导航
    $('prevMonth').addEventListener('click', () => {
        state.calendarMonth--;
        if (state.calendarMonth < 0) {
            state.calendarMonth = 11;
            state.calendarYear--;
        }
        renderCalendar();
    });
    
    $('nextMonth').addEventListener('click', () => {
        state.calendarMonth++;
        if (state.calendarMonth > 11) {
            state.calendarMonth = 0;
            state.calendarYear++;
        }
        renderCalendar();
    });
    
    // 语音按钮
    $('voiceBtn').addEventListener('click', toggleVoice);
    
    // 文本输入
    $('sendBtn').addEventListener('click', handleTextInput);
    $('textInput').addEventListener('keypress', e => {
        if (e.key === 'Enter') handleTextInput();
    });
}

// ==================== 核心NLP解析器 ====================
function parseInput(text) {
    const result = {
        title: '',
        date: '',
        time: '09:00',
        action: 'add'
    };
    
    // 原始文本
    let cleanText = text.trim();
    
    // ========== 1. 识别意图 ==========
    // 删除意图
    if (/删除|取消|移除|去掉/.test(cleanText)) {
        result.action = 'delete';
        // 提取要删除的事件名
        cleanText = cleanText.replace(/删除|取消|移除|去掉/g, '');
        result.title = cleanText.replace(/的日程|日程|事件|安排/g, '').trim();
        return result;
    }
    
    // 查询意图
    if (/查看|有什么|查询|看看|显示/.test(cleanText) && /日程|安排|计划|事件/.test(cleanText)) {
        result.action = 'query';
        // 提取日期
        result.date = extractDate(cleanText);
        return result;
    }
    
    // ========== 2. 提取日期 ==========
    result.date = extractDate(cleanText);
    
    // ========== 3. 提取时间 ==========
    const timeResult = extractTime(cleanText);
    result.time = timeResult.time;
    cleanText = timeResult.text;
    
    // ========== 4. 提取事件名 ==========
    // 移除日期关键词
    cleanText = cleanText
        .replace(/今天|明天|后天|大后天|下周[一二三四五六日天]/g, '')
        .replace(/\d+月\d+[日号]?/g, '')
        .replace(/\d{4}[-\/年]\d{1,2}[-\/月]\d{1,2}[日号]?/g, '');
    
    // 移除时间关键词
    cleanText = cleanText
        .replace(/上午|下午|晚上|中午|早上|傍晚|凌晨/g, '')
        .replace(/\d{1,2}[点时:：]\d{0,2}[分]?/g, '')
        .replace(/\d{1,2}[点时](半|半点)?/g, '')
        .replace(/am|pm|AM|PM/g, '');
    
    // 移除其他干扰词
    cleanText = cleanText
        .replace(/的|有|要|去|在|我/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    
    result.title = cleanText || '新日程';
    
    return result;
}

// ========== 日期提取 ==========
function extractDate(text) {
    const today = new Date();
    const todayStr = formatDate(today);
    
    // 今天
    if (/今天/.test(text)) return todayStr;
    
    // 明天
    if (/明天/.test(text)) return formatDate(addDays(today, 1));
    
    // 后天
    if (/后天/.test(text)) return formatDate(addDays(today, 2));
    
    // 大后天
    if (/大后天/.test(text)) return formatDate(addDays(today, 3));
    
    // 下周X
    const weekMap = {
        '日': 0, '天': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6
    };
    const weekMatch = text.match(/下周([一二三四五六日天])/);
    if (weekMatch) {
        const targetDay = weekMap[weekMatch[1]];
        const currentDay = today.getDay();
        let daysUntil = targetDay - currentDay + 7;
        if (daysUntil <= 7) daysUntil += 7;
        return formatDate(addDays(today, daysUntil));
    }
    
    // 这周X
    const thisWeekMatch = text.match(/这周([一二三四五六日天]|周[一二三四五六日天])/);
    if (thisWeekMatch) {
        const targetDay = weekMap[thisWeekMatch[1].replace('周', '')];
        const currentDay = today.getDay();
        let daysUntil = targetDay - currentDay;
        if (daysUntil < 0) daysUntil += 7;
        return formatDate(addDays(today, daysUntil));
    }
    
    // 具体日期：X月X日
    const dateMatch = text.match(/(\d{1,2})月(\d{1,2})[日号]?/);
    if (dateMatch) {
        const month = parseInt(dateMatch[1]) - 1;
        const day = parseInt(dateMatch[2]);
        const year = today.getFullYear();
        // 如果月份已过，算明年
        const date = new Date(month < today.getMonth() ? year + 1 : year, month, day);
        return formatDate(date);
    }
    
    // 具体日期：YYYY-MM-DD 或 YYYY/MM/DD
    const fullDateMatch = text.match(/(\d{4})[-\/年](\d{1,2})[-\/月](\d{1,2})[日号]?/);
    if (fullDateMatch) {
        return `${fullDateMatch[1]}-${fullDateMatch[2].padStart(2, '0')}-${fullDateMatch[3].padStart(2, '0')}`;
    }
    
    // 默认今天
    return todayStr;
}

// ========== 时间提取 ==========
function extractTime(text) {
    let time = '09:00';
    let cleanText = text;
    
    // 下午X点 / 上午X点 / 晚上X点
    const periodMatch = text.match(/(上午|下午|晚上|中午|早上|傍晚|凌晨)?\s*(\d{1,2})[点时](\d{1,2})?[分]?/);
    
    if (periodMatch) {
        let hour = parseInt(periodMatch[2]);
        const minute = periodMatch[3] ? parseInt(periodMatch[3]) : 0;
        const period = periodMatch[1] || '';
        
        // 下午/晚上 3点 = 15点
        if ((period === '下午' || period === '晚上' || period === '傍晚') && hour < 12) {
            hour += 12;
        }
        // 中午默认12点
        if (period === '中午' && hour < 12) {
            hour = hour < 6 ? hour + 12 : hour;
        }
        // 凌晨保持原样
        // 上午保持原样
        
        time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
        
        // 从文本中移除时间部分
        cleanText = text.replace(periodMatch[0], '');
    }
    
    // X点半
    const halfMatch = text.match(/(\d{1,2})点半/);
    if (halfMatch) {
        let hour = parseInt(halfMatch[1]);
        // 检查前面是否有下午/晚上
        if (/下午|晚上/.test(text) && hour < 12) {
            hour += 12;
        }
        time = `${String(hour).padStart(2, '0')}:30`;
        cleanText = text.replace(halfMatch[0], '');
    }
    
    return { time, text: cleanText };
}

// ==================== 语音识别 ====================
let recognition = null;

function toggleVoice() {
    if (state.voiceState === 'idle') {
        startVoice();
    } else if (state.voiceState === 'listening') {
        stopVoice();
    }
}

function initRecognition() {
    // 检查浏览器支持
    if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
        showToast('您的浏览器不支持语音识别，请使用 Chrome/Safari/Edge', 'error');
        $('voiceStatus').textContent = '浏览器不支持';
        return false;
    }
    
    // 检查协议
    if (location.protocol === 'file:') {
        showToast('请通过本地服务器打开，或使用文本输入', 'warning');
        $('voiceStatus').textContent = '需要 HTTP 协议';
        return false;
    }
    
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = true; // 开启中间结果，提升体验
    recognition.lang = 'zh-CN';
    recognition.maxAlternatives = 1;
    
    recognition.onstart = () => {
        state.voiceState = 'listening';
        $('voiceBtn').classList.add('listening');
        $('rippleWrapper').classList.add('active');
        $('voiceStatus').textContent = '正在聆听...';
        $('recognitionContent').innerHTML = `
            <div class="recognition-placeholder">
                <span class="icon">🎤</span>
                <span class="text">请说出你的日程...</span>
            </div>
        `;
    };
    
    recognition.onresult = (event) => {
        // 获取最终结果
        const result = event.results[event.results.length - 1];
        if (result.isFinal) {
            const text = result[0].transcript;
            processInput(text);
        } else {
            // 显示中间结果
            const interimText = result[0].transcript;
            $('recognitionContent').innerHTML = `
                <div class="recognition-result">
                    <div class="result-text" style="color: var(--text-secondary);">"${interimText}"</div>
                    <div style="font-size: 12px; color: var(--text-muted); text-align: center;">识别中...</div>
                </div>
            `;
        }
    };
    
    recognition.onerror = (event) => {
        console.error('语音识别错误:', event.error);
        let msg = '语音识别失败';
        
        switch (event.error) {
            case 'not-allowed':
            case 'permission-denied':
                msg = '请允许访问麦克风';
                break;
            case 'no-speech':
                msg = '未检测到语音，请重试';
                break;
            case 'audio-capture':
                msg = '无法访问麦克风';
                break;
            case 'network':
                msg = '网络连接失败';
                break;
            case 'aborted':
                msg = '语音识别已取消';
                break;
            case 'service-not-allowed':
                msg = '请使用 HTTPS 或 localhost';
                break;
        }
        
        showToast(msg, 'error');
        $('recognitionContent').innerHTML = `
            <div class="recognition-placeholder">
                <span class="icon">❌</span>
                <span class="text" style="color: var(--danger);">${msg}</span>
            </div>
        `;
        resetVoice();
    };
    
    recognition.onend = () => {
        // 如果还在 listening 状态，说明没有成功识别
        if (state.voiceState === 'listening') {
            resetVoice();
        }
    };
    
    return true;
}

function startVoice() {
    if (!recognition) {
        if (!initRecognition()) return;
    }
    
    try {
        // 先重置状态
        state.voiceState = 'idle';
        $('voiceBtn').classList.remove('listening', 'processing');
        
        // 延迟启动，避免快速点击
        setTimeout(() => {
            try {
                recognition.start();
            } catch (e) {
                console.error('启动失败:', e);
                // 如果已经在运行，先停止再启动
                if (e.name === 'InvalidStateError') {
                    recognition.stop();
                    setTimeout(() => {
                        try {
                            recognition.start();
                        } catch (e2) {
                            showToast('语音识别启动失败，请刷新页面重试', 'error');
                            resetVoice();
                        }
                    }, 100);
                } else {
                    showToast('语音识别启动失败', 'error');
                    resetVoice();
                }
            }
        }, 100);
    } catch (e) {
        console.error('启动异常:', e);
        showToast('语音识别异常', 'error');
        resetVoice();
    }
}

function stopVoice() {
    if (recognition) {
        try {
            recognition.stop();
        } catch (e) {
            console.error('停止失败:', e);
        }
    }
    resetVoice();
}

function resetVoice() {
    state.voiceState = 'idle';
    $('voiceBtn').classList.remove('listening', 'processing');
    $('rippleWrapper').classList.remove('active');
    $('voiceStatus').textContent = '点击开始语音输入';
}

// ==================== 处理输入 ====================
function handleTextInput() {
    const text = $('textInput').value.trim();
    if (!text) {
        showToast('请输入内容', 'warning');
        return;
    }
    processInput(text);
    $('textInput').value = '';
}

function processInput(text) {
    state.voiceState = 'processing';
    $('voiceBtn').classList.remove('listening');
    $('voiceBtn').classList.add('processing');
    $('voiceStatus').textContent = '解析中...';
    
    // 使用NLP解析
    const result = parseInput(text);
    
    // 显示解析结果
    $('recognitionContent').innerHTML = `
        <div class="recognition-result">
            <div class="result-text">"${text}"</div>
        </div>
    `;
    
    // 执行操作
    setTimeout(() => {
        executeAction(result, text);
    }, 300);
}

function executeAction(result, originalText) {
    switch (result.action) {
        case 'add':
            // 检查冲突
            const conflict = state.events.find(e => e.date === result.date && e.time === result.time);
            if (conflict) {
                showToast(`时间冲突：已存在 "${conflict.title}"`, 'warning');
            }
            
            const newEvent = {
                id: Date.now().toString(),
                title: result.title,
                date: result.date,
                time: result.time
            };
            state.events.push(newEvent);
            saveEvents();
            
            // 更新UI
            state.selectedDate = new Date(result.date);
            renderCalendar();
            renderEvents();
            
            // 显示结果
            $('recognitionContent').innerHTML = `
                <div class="recognition-result">
                    <div class="result-text">"${originalText}"</div>
                    <div class="result-item">
                        <span class="result-icon">✅</span>
                        <div class="result-info">
                            <div class="result-title">已添加日程</div>
                            <div class="result-detail">${result.title} · ${formatDisplayDate(result.date)} ${result.time}</div>
                        </div>
                    </div>
                </div>
            `;
            showToast(`已添加：${result.title}`, 'success');
            break;
            
        case 'delete':
            const index = state.events.findIndex(e => 
                e.title.includes(result.title) || result.title.includes(e.title)
            );
            
            if (index !== -1) {
                const deleted = state.events.splice(index, 1)[0];
                saveEvents();
                renderCalendar();
                renderEvents();
                
                $('recognitionContent').innerHTML = `
                    <div class="recognition-result">
                        <div class="result-text">"${originalText}"</div>
                        <div class="result-item">
                            <span class="result-icon">🗑️</span>
                            <div class="result-info">
                                <div class="result-title">已删除</div>
                                <div class="result-detail">${deleted.title}</div>
                            </div>
                        </div>
                    </div>
                `;
                showToast(`已删除：${deleted.title}`, 'success');
            } else {
                $('recognitionContent').innerHTML = `
                    <div class="recognition-result">
                        <div class="result-text">"${originalText}"</div>
                        <div class="result-error">未找到日程：${result.title}</div>
                    </div>
                `;
                showToast('未找到该日程', 'error');
            }
            break;
            
        case 'query':
            state.selectedDate = new Date(result.date);
            renderCalendar();
            renderEvents();
            
            const dayEvents = state.events.filter(e => e.date === result.date);
            
            if (dayEvents.length === 0) {
                $('recognitionContent').innerHTML = `
                    <div class="recognition-result">
                        <div class="result-text">"${originalText}"</div>
                        <div class="result-item">
                            <span class="result-icon">📅</span>
                            <div class="result-info">
                                <div class="result-title">${formatDisplayDate(result.date)}</div>
                                <div class="result-detail">暂无日程安排</div>
                            </div>
                        </div>
                    </div>
                `;
            } else {
                const list = dayEvents.map(e => `${e.time} ${e.title}`).join('、');
                $('recognitionContent').innerHTML = `
                    <div class="recognition-result">
                        <div class="result-text">"${originalText}"</div>
                        <div class="result-item">
                            <span class="result-icon">📋</span>
                            <div class="result-info">
                                <div class="result-title">${formatDisplayDate(result.date)} · ${dayEvents.length}项日程</div>
                                <div class="result-detail">${list}</div>
                            </div>
                        </div>
                    </div>
                `;
            }
            break;
    }
    
    resetVoice();
}

// ==================== 日程管理 ====================
function loadEvents() {
    const stored = localStorage.getItem('voice_calendar_events');
    state.events = stored ? JSON.parse(stored) : [];
}

function saveEvents() {
    localStorage.setItem('voice_calendar_events', JSON.stringify(state.events));
}

function deleteEvent(id) {
    state.events = state.events.filter(e => e.id !== id);
    saveEvents();
    renderCalendar();
    renderEvents();
    showToast('日程已删除', 'success');
}

// ==================== 渲染函数 ====================
function renderCurrentDate() {
    const now = new Date();
    const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    $('currentDate').textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${weekDays[now.getDay()]}`;
}

function renderCalendar() {
    const year = state.calendarYear;
    const month = state.calendarMonth;
    
    // 标题
    $('calendarTitle').textContent = `${year}年${month + 1}月`;
    
    // 计算日期
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const startWeekday = firstDay.getDay();
    const prevMonthLastDay = new Date(year, month, 0).getDate();
    
    const today = new Date();
    const todayStr = formatDate(today);
    const selectedStr = formatDate(state.selectedDate);
    
    let html = '';
    
    // 上月日期
    for (let i = startWeekday - 1; i >= 0; i--) {
        html += `<div class="calendar-day other-month">${prevMonthLastDay - i}</div>`;
    }
    
    // 当月日期
    for (let day = 1; day <= lastDay.getDate(); day++) {
        const dateStr = formatDate(new Date(year, month, day));
        const isToday = dateStr === todayStr;
        const isSelected = dateStr === selectedStr;
        const dayEvents = state.events.filter(e => e.date === dateStr);
        
        let classes = 'calendar-day';
        if (isToday) classes += ' today';
        if (isSelected) classes += ' selected';
        
        let dotsHtml = '';
        if (dayEvents.length > 0) {
            const dotCount = Math.min(dayEvents.length, 3);
            dotsHtml = '<div class="day-dots">';
            for (let i = 0; i < dotCount; i++) {
                dotsHtml += '<span class="day-dot"></span>';
            }
            dotsHtml += '</div>';
            
            if (dayEvents.length > 3) {
                dotsHtml += `<span class="day-count">${dayEvents.length}</span>`;
            }
        }
        
        html += `<div class="${classes}" onclick="selectDate('${dateStr}')">${day}${dotsHtml}</div>`;
    }
    
    // 下月日期
    const totalCells = startWeekday + lastDay.getDate();
    const remaining = 42 - totalCells;
    for (let day = 1; day <= remaining; day++) {
        html += `<div class="calendar-day other-month">${day}</div>`;
    }
    
    $('calendarDays').innerHTML = html;
}

function selectDate(dateStr) {
    state.selectedDate = new Date(dateStr);
    renderCalendar();
    renderEvents();
}

function renderEvents() {
    const dateStr = formatDate(state.selectedDate);
    const todayStr = formatDate(new Date());
    const isToday = dateStr === todayStr;
    
    // 标题
    if (isToday) {
        $('selectedDateTitle').textContent = '今日日程';
    } else {
        const weekDays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        const date = state.selectedDate;
        $('selectedDateTitle').textContent = `${date.getMonth() + 1}月${date.getDate()}日 ${weekDays[date.getDay()]}`;
    }
    
    // 获取日程
    const dayEvents = state.events.filter(e => e.date === dateStr);
    dayEvents.sort((a, b) => a.time.localeCompare(b.time));
    
    // 数量
    $('eventCount').textContent = dayEvents.length > 0 ? `${dayEvents.length}项` : '';
    $('eventCount').style.display = dayEvents.length > 0 ? 'inline' : 'none';
    
    // 列表
    if (dayEvents.length === 0) {
        $('eventsList').innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📅</div>
                <p class="empty-text">暂无日程</p>
                <p class="empty-hint">说一句话开始创建你的日程</p>
            </div>
        `;
        return;
    }
    
    $('eventsList').innerHTML = dayEvents.map(event => `
        <div class="event-card ${event.date === todayStr ? 'today' : ''}">
            <div class="event-time">${event.time}</div>
            <div class="event-info">
                <div class="event-title">${event.title}</div>
                <div class="event-date">${formatDisplayDate(event.date)}</div>
            </div>
            <button class="event-delete" onclick="deleteEvent('${event.id}')">×</button>
        </div>
    `).join('');
}

// ==================== 工具函数 ====================
function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
}

function formatDisplayDate(dateStr) {
    const date = new Date(dateStr);
    const today = new Date();
    const todayStr = formatDate(today);
    const tomorrowStr = formatDate(addDays(today, 1));
    
    if (dateStr === todayStr) return '今天';
    if (dateStr === tomorrowStr) return '明天';
    
    return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    
    $('toastContainer').appendChild(toast);
    
    setTimeout(() => {
        toast.classList.add('hide');
        setTimeout(() => toast.remove(), 300);
    }, 2500);
}

// ==================== 启动 ====================
document.addEventListener('DOMContentLoaded', init);
