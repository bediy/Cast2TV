/**
 * Cast2TV Chrome扩展程序 - 弹出页面脚本
 * 负责处理弹出页面的交互逻辑和与后台脚本的通信
 */

// DOM元素引用
let mediaContainer, mediaList, emptyState, mediaCount, loading;

// 当前媒体会话数据
let currentSessions = {};

/**
 * 页面加载完成后初始化
 */
document.addEventListener('DOMContentLoaded', async () => {
    await initializePopup();
});

/**
 * 初始化弹出页面
 */
async function initializePopup() {
    try {
        console.log('开始初始化弹出页面');
        
        // 获取DOM元素引用
        initializeElements();
        
        // 显示加载状态
        showLoading(true);
        
        // 设置消息监听器
        setupMessageListener();
        
        // 检查background连接
        const isConnected = await checkBackgroundConnection();
        if (!isConnected) {
            console.warn('Background连接失败，但继续尝试加载媒体会话');
        }
        
        // 加载媒体会话数据
        await loadMediaSessions();
        
        // 隐藏加载状态
        showLoading(false);
        
        console.log('弹出页面初始化完成');
    } catch (error) {
        console.error('弹出页面初始化失败:', error);
        showEmptyState();
    }
}

/**
 * 初始化DOM元素引用
 */
function initializeElements() {
    mediaContainer = document.getElementById('mediaContainer');
    mediaList = document.getElementById('mediaList');
    emptyState = document.getElementById('emptyState');
    mediaCount = document.getElementById('mediaCount');
    loading = document.getElementById('loading');
}

/**
 * 显示或隐藏加载状态
 * @param {boolean} show - 是否显示加载状态
 */
function showLoading(show) {
    if (loading) {
        loading.style.display = show ? 'flex' : 'none';
    }
}

/**
 * 从后台脚本加载媒体会话数据
 */
async function loadMediaSessions() {
    let retryCount = 0;
    const maxRetries = 3;
    
    while (retryCount < maxRetries) {
        try {
            console.log(`尝试加载媒体会话 (第${retryCount + 1}次)`);
            
            // 检查runtime是否可用
            if (!chrome.runtime || !chrome.runtime.sendMessage) {
                throw new Error('Chrome runtime不可用');
            }
            
            // 向后台脚本发送获取媒体列表的消息
            const response = await chrome.runtime.sendMessage({
                type: 'GET_MEDIA_LIST'
            });
            
            if (response && response.success) {
                console.log('成功获取媒体列表:', response.mediaList);
                currentSessions = response.mediaList || {};
                updateMediaDisplay();
                return; // 成功后退出重试循环
            } else {
                console.error('获取媒体列表失败:', response);
                throw new Error(response?.error || '未知错误');
            }
        } catch (error) {
            console.error(`加载媒体会话时出错 (第${retryCount + 1}次):`, error);
            
            // 检查是否是连接错误
            if (error.message && error.message.includes('Could not establish connection')) {
                console.log('检测到连接错误，可能是Service Worker未启动');
                
                // 尝试唤醒Service Worker
                try {
                    await chrome.runtime.getBackgroundPage();
                    console.log('尝试唤醒Service Worker');
                } catch (wakeupError) {
                    console.log('无法唤醒Service Worker:', wakeupError);
                }
            }
            
            retryCount++;
            
            if (retryCount < maxRetries) {
                // 等待一段时间后重试
                const delay = Math.min(1000 * Math.pow(2, retryCount), 5000);
                console.log(`等待 ${delay}ms 后重试`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } else {
                console.error('所有重试都失败了，显示空状态');
                showEmptyState();
            }
        }
    }
}

/**
 * 检查与background script的连接
 */
async function checkBackgroundConnection() {
    try {
        console.log('检查background连接');
        const response = await chrome.runtime.sendMessage({ type: 'PING' });
        console.log('Background连接检查结果:', response);
        return response && response.success;
    } catch (error) {
        console.error('Background连接检查失败:', error);
        return false;
    }
}

/**
 * 设置消息监听器，接收后台脚本的实时更新
 */
function setupMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        console.log('Popup收到消息:', message.type, message);
        
        if (message.type === 'MEDIA_LIST_UPDATED') {
            // 媒体列表更新时刷新显示
            console.log('媒体列表已更新:', message.data);
            currentSessions = message.data || {};
            updateMediaDisplay();
        }
    });
    
    console.log('Popup消息监听器已设置');
}

/**
 * 更新媒体显示
 */
function updateMediaDisplay() {
    const sessionKeys = Object.keys(currentSessions);
    const activeSessionsCount = sessionKeys.length;
    
    // 更新媒体数量显示
    updateMediaCount(activeSessionsCount);
    
    if (activeSessionsCount === 0) {
        showEmptyState();
    } else {
        showMediaList();
        renderMediaItems();
    }
}

/**
 * 更新媒体数量显示
 * @param {number} count - 媒体数量
 */
function updateMediaCount(count) {
    if (mediaCount) {
        mediaCount.textContent = `${count}个正在播放`;
    }
}

/**
 * 显示空状态
 */
function showEmptyState() {
    if (emptyState && mediaList) {
        emptyState.style.display = 'flex';
        mediaList.style.display = 'none';
    }
}

/**
 * 显示媒体列表
 */
function showMediaList() {
    if (emptyState && mediaList) {
        emptyState.style.display = 'none';
        mediaList.style.display = 'block';
    }
}

/**
 * 渲染媒体项目列表
 */
function renderMediaItems() {
    if (!mediaList) return;
    
    // 清空现有列表
    mediaList.innerHTML = '';
    
    // 遍历所有媒体会话并创建DOM元素
    Object.entries(currentSessions).forEach(([sessionId, session]) => {
        const mediaItem = createMediaItem(sessionId, session);
        mediaList.appendChild(mediaItem);
    });
}

/**
 * 创建媒体项目DOM元素
 * @param {string} sessionId - 会话ID
 * @param {Object} session - 媒体会话数据
 * @returns {HTMLElement} 媒体项目元素
 */
function createMediaItem(sessionId, session) {
    const item = document.createElement('div');
    item.className = `media-item ${session.playbackState === 'playing' ? 'playing' : ''}`;
    item.dataset.sessionId = sessionId;
    
    // 获取封面图片URL
    const artworkUrl = getArtworkUrl(session.artwork);
    
    // 构建HTML内容
    item.innerHTML = `
        <div class="media-artwork ${!artworkUrl ? 'no-image' : ''}" 
             style="${artworkUrl ? `background-image: url('${artworkUrl}')` : ''}">
            ${!artworkUrl ? '🎵' : ''}
        </div>
        <div class="media-info">
            <div class="media-title" title="${escapeHtml(session.title || '未知标题')}">
                ${escapeHtml(session.title || '未知标题')}
            </div>
            <div class="media-artist" title="${escapeHtml(session.artist || '未知艺术家')}">
                ${escapeHtml(session.artist || '未知艺术家')}
            </div>
            <div class="media-source" title="${escapeHtml(session.tabInfo?.title || session.url || '')}">
                ${escapeHtml(session.tabInfo?.title || session.url || '')}
            </div>
        </div>
        <div class="media-controls">
            <button class="control-btn" data-action="previous" title="上一首">
                ⏮
            </button>
            <button class="control-btn primary" data-action="${session.playbackState === 'playing' ? 'pause' : 'play'}" title="${session.playbackState === 'playing' ? '暂停' : '播放'}">
                ${session.playbackState === 'playing' ? '⏸' : '▶'}
            </button>
            <button class="control-btn" data-action="next" title="下一首">
                ⏭
            </button>
        </div>
        <div class="playback-indicator ${session.playbackState === 'playing' ? '' : 'paused'}"></div>
    `;
    
    // 添加点击事件监听器
    setupMediaItemEvents(item, sessionId, session);
    
    return item;
}

/**
 * 设置媒体项目的事件监听器
 * @param {HTMLElement} item - 媒体项目元素
 * @param {string} sessionId - 会话ID
 * @param {Object} session - 媒体会话数据
 */
function setupMediaItemEvents(item, sessionId, session) {
    // 点击媒体项目切换到对应标签页
    item.addEventListener('click', (e) => {
        if (!e.target.closest('.control-btn')) {
            switchToTab(session.tabId);
        }
    });
    
    // 控制按钮点击事件
    const controlButtons = item.querySelectorAll('.control-btn');
    controlButtons.forEach(button => {
        button.addEventListener('click', (e) => {
            e.stopPropagation();
            const action = button.dataset.action;
            handleMediaControl(sessionId, action);
        });
    });
}

/**
 * 获取封面图片URL
 * @param {Array} artwork - 封面图片数组
 * @returns {string|null} 图片URL或null
 */
function getArtworkUrl(artwork) {
    if (!artwork || !Array.isArray(artwork) || artwork.length === 0) {
        return null;
    }
    
    // 优先选择较大尺寸的图片
    const sortedArtwork = artwork.sort((a, b) => {
        const aSize = parseInt(a.sizes?.split('x')[0]) || 0;
        const bSize = parseInt(b.sizes?.split('x')[0]) || 0;
        return bSize - aSize;
    });
    
    return sortedArtwork[0]?.src || null;
}

/**
 * 转义HTML特殊字符
 * @param {string} text - 要转义的文本
 * @returns {string} 转义后的文本
 */
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/**
 * 切换到指定标签页
 * @param {number} tabId - 标签页ID
 */
async function switchToTab(tabId) {
    try {
        await chrome.tabs.update(tabId, { active: true });
        // 关闭弹出窗口
        window.close();
    } catch (error) {
        console.error('切换标签页失败:', error);
    }
}

/**
 * 处理媒体控制操作
 * @param {string} sessionId - 会话ID
 * @param {string} action - 控制动作
 */
async function handleMediaControl(sessionId, action) {
    try {
        // 向后台脚本发送媒体控制消息
        const response = await chrome.runtime.sendMessage({
            type: 'MEDIA_CONTROL',
            data: {
                sessionId: sessionId,
                action: action
            }
        });
        
        if (!response || !response.success) {
            console.error('媒体控制操作失败:', response);
        }
    } catch (error) {
        console.error('发送媒体控制消息时出错:', error);
    }
}

/**
 * 错误处理函数
 * @param {Error} error - 错误对象
 * @param {string} context - 错误上下文
 */
function handleError(error, context) {
    console.error(`${context}:`, error);
    
    // 可以在这里添加用户友好的错误提示
    // 例如显示toast消息或错误状态
}