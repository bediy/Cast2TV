/**
 * Cast2TV Chrome扩展程序 - 后台服务脚本
 * 负责数据管理、消息通信和与Chrome API的交互
 * 使用Manifest V3的Service Worker模式
 */

// 媒体会话存储键名
const STORAGE_KEY = 'activeSessions';
const SETTINGS_KEY = 'settings';

// 当前活跃的媒体会话
let activeSessions = {};

// 扩展程序设置
let settings = {
    autoCleanup: true,
    maxSessions: 10,
    theme: 'dark'
};

/**
 * Service Worker启动时初始化
 */
chrome.runtime.onStartup.addListener(async () => {
    console.log('Cast2TV后台脚本启动');
    await initializeBackground();
});

/**
 * 扩展程序安装时初始化
 */
chrome.runtime.onInstalled.addListener(async () => {
    console.log('Cast2TV扩展程序已安装');
    await initializeBackground();
});

/**
 * Service Worker激活时初始化（确保消息监听器始终可用）
 */
self.addEventListener('activate', async (event) => {
    console.log('Service Worker激活');
    event.waitUntil(initializeBackground());
});

// 立即初始化（防止Service Worker延迟启动）
(async () => {
    console.log('立即初始化后台脚本');
    await initializeBackground();
})();

/**
 * 初始化后台脚本
 */
async function initializeBackground() {
    try {
        // 从存储中加载数据
        await loadStoredData();
        
        // 设置标签页更新监听器
        setupTabListeners();
        
        // 设置消息监听器
        setupMessageListeners();
        
        // 清理无效会话
        await cleanupInactiveSessions();
        
        console.log('后台脚本初始化完成');
    } catch (error) {
        console.error('后台脚本初始化失败:', error);
    }
}

/**
 * 从Chrome Storage加载存储的数据
 */
async function loadStoredData() {
    try {
        const result = await chrome.storage.local.get([STORAGE_KEY, SETTINGS_KEY]);
        
        if (result[STORAGE_KEY]) {
            activeSessions = result[STORAGE_KEY];
        }
        
        if (result[SETTINGS_KEY]) {
            settings = { ...settings, ...result[SETTINGS_KEY] };
        }
        
        console.log('已加载存储数据:', { sessionsCount: Object.keys(activeSessions).length, settings });
    } catch (error) {
        console.error('加载存储数据失败:', error);
    }
}

/**
 * 保存数据到Chrome Storage
 */
async function saveToStorage() {
    try {
        await chrome.storage.local.set({
            [STORAGE_KEY]: activeSessions,
            [SETTINGS_KEY]: settings
        });
    } catch (error) {
        console.error('保存数据到存储失败:', error);
    }
}

/**
 * 设置标签页事件监听器
 */
function setupTabListeners() {
    // 标签页关闭时清理对应的媒体会话
    chrome.tabs.onRemoved.addListener((tabId) => {
        const sessionId = `tab_${tabId}`;
        if (activeSessions[sessionId]) {
            delete activeSessions[sessionId];
            saveToStorage();
            notifyPopupUpdate();
            console.log(`标签页 ${tabId} 关闭，已清理媒体会话`);
        }
    });
    
    // 标签页更新时更新会话信息
    chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
        const sessionId = `tab_${tabId}`;
        if (activeSessions[sessionId] && changeInfo.title) {
            // 更新标签页信息
            activeSessions[sessionId].tabInfo = {
                title: tab.title,
                favIconUrl: tab.favIconUrl,
                url: tab.url
            };
            await saveToStorage();
            notifyPopupUpdate();
        }
    });
}

/**
 * 设置消息监听器
 */
function setupMessageListeners() {
    // 移除现有的监听器（如果存在）
    if (chrome.runtime.onMessage.hasListeners()) {
        chrome.runtime.onMessage.removeListener(handleMessage);
    }
    
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        console.log('收到消息:', message.type, '来自:', sender.tab?.url || 'popup');
        handleMessage(message, sender, sendResponse);
        return true; // 保持消息通道开放以支持异步响应
    });
    
    console.log('消息监听器已设置');
}

/**
 * 处理接收到的消息
 * @param {Object} message - 消息对象
 * @param {Object} sender - 发送者信息
 * @param {Function} sendResponse - 响应函数
 */
async function handleMessage(message, sender, sendResponse) {
    console.log('开始处理消息:', message.type);
    
    try {
        switch (message.type) {
            case 'MEDIA_UPDATE':
                console.log('处理媒体更新:', message.data);
                await handleMediaUpdate(message.data, sender);
                sendResponse({ success: true });
                break;
                
            case 'MEDIA_CONTROL':
                console.log('处理媒体控制:', message.data);
                await handleMediaControl(message.data);
                sendResponse({ success: true });
                break;
                
            case 'GET_MEDIA_LIST':
                console.log('获取媒体列表，当前会话数:', Object.keys(activeSessions).length);
                const response = {
                    success: true,
                    mediaList: activeSessions
                };
                console.log('发送媒体列表响应:', response);
                sendResponse(response);
                break;
                
            case 'PING':
                // 健康检查消息
                console.log('收到ping消息');
                sendResponse({ success: true, message: 'pong' });
                break;
                
            default:
                console.warn('未知消息类型:', message.type);
                sendResponse({ success: false, error: '未知消息类型' });
        }
    } catch (error) {
        console.error('处理消息时出错:', error);
        sendResponse({ success: false, error: error.message });
    }
}

/**
 * 处理媒体更新消息
 * @param {Object} mediaData - 媒体数据
 * @param {Object} sender - 发送者信息
 */
async function handleMediaUpdate(mediaData, sender) {
    if (!sender.tab) {
        console.warn('无效的发送者标签页信息');
        return;
    }
    
    const tabId = sender.tab.id;
    const sessionId = `tab_${tabId}`;
    
    // 创建或更新媒体会话
    const session = {
        tabId: tabId,
        url: sender.tab.url,
        title: mediaData.title || '未知标题',
        artist: mediaData.artist || '未知艺术家',
        album: mediaData.album || '',
        artwork: mediaData.artwork || [],
        playbackState: mediaData.playbackState || 'none',
        duration: mediaData.duration || 0,
        position: mediaData.position || 0,
        lastUpdated: Date.now(),
        tabInfo: {
            title: sender.tab.title,
            favIconUrl: sender.tab.favIconUrl,
            url: sender.tab.url
        }
    };
    
    // 如果播放状态为none或paused超过一定时间，则移除会话
    if (mediaData.playbackState === 'none') {
        if (activeSessions[sessionId]) {
            delete activeSessions[sessionId];
            console.log(`移除停止播放的媒体会话: ${sessionId}`);
        }
    } else {
        activeSessions[sessionId] = session;
        console.log(`更新媒体会话: ${sessionId}`, session);
    }
    
    // 检查会话数量限制
    await enforceSessionLimit();
    
    // 保存到存储
    await saveToStorage();
    
    // 通知弹出页面更新
    notifyPopupUpdate();
}

/**
 * 处理媒体控制消息
 * @param {Object} controlData - 控制数据
 */
async function handleMediaControl(controlData) {
    const { sessionId, action } = controlData;
    const session = activeSessions[sessionId];
    
    if (!session) {
        console.warn('找不到指定的媒体会话:', sessionId);
        return;
    }
    
    try {
        // 向对应标签页发送控制指令
        await chrome.tabs.sendMessage(session.tabId, {
            type: 'MEDIA_CONTROL_ACTION',
            action: action
        });
        
        console.log(`发送媒体控制指令: ${action} 到标签页 ${session.tabId}`);
    } catch (error) {
        console.error('发送媒体控制指令失败:', error);
        
        // 如果标签页不存在，清理会话
        if (error.message.includes('No tab with id')) {
            delete activeSessions[sessionId];
            await saveToStorage();
            notifyPopupUpdate();
        }
    }
}

/**
 * 强制执行会话数量限制
 */
async function enforceSessionLimit() {
    const sessionKeys = Object.keys(activeSessions);
    if (sessionKeys.length > settings.maxSessions) {
        // 按最后更新时间排序，移除最旧的会话
        const sortedSessions = sessionKeys.sort((a, b) => {
            return activeSessions[a].lastUpdated - activeSessions[b].lastUpdated;
        });
        
        const sessionsToRemove = sortedSessions.slice(0, sessionKeys.length - settings.maxSessions);
        sessionsToRemove.forEach(sessionId => {
            delete activeSessions[sessionId];
        });
        
        console.log(`移除 ${sessionsToRemove.length} 个旧的媒体会话`);
    }
}

/**
 * 清理无效的媒体会话
 */
async function cleanupInactiveSessions() {
    if (!settings.autoCleanup) return;
    
    const now = Date.now();
    const maxAge = 5 * 60 * 1000; // 5分钟
    
    const sessionIds = Object.keys(activeSessions);
    let cleanedCount = 0;
    
    for (const sessionId of sessionIds) {
        const session = activeSessions[sessionId];
        
        // 检查会话是否过期
        if (now - session.lastUpdated > maxAge) {
            try {
                // 检查标签页是否仍然存在
                await chrome.tabs.get(session.tabId);
            } catch (error) {
                // 标签页不存在，删除会话
                delete activeSessions[sessionId];
                cleanedCount++;
            }
        }
    }
    
    if (cleanedCount > 0) {
        console.log(`清理了 ${cleanedCount} 个无效的媒体会话`);
        await saveToStorage();
        notifyPopupUpdate();
    }
}

/**
 * 通知弹出页面更新媒体列表
 */
function notifyPopupUpdate() {
    // 向所有扩展程序页面发送更新消息
    chrome.runtime.sendMessage({
        type: 'MEDIA_LIST_UPDATED',
        data: activeSessions
    }).catch(() => {
        // 忽略没有接收者的错误（弹出页面可能未打开）
    });
}

/**
 * 定期清理任务
 */
setInterval(async () => {
    await cleanupInactiveSessions();
}, 60000); // 每分钟执行一次清理

/**
 * 错误处理函数
 * @param {Error} error - 错误对象
 * @param {string} context - 错误上下文
 */
function handleError(error, context) {
    console.error(`${context}:`, error);
    
    // 可以在这里添加错误报告或恢复逻辑
}