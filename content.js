/**
 * Cast2TV Chrome扩展程序 - 内容脚本
 * 负责检测页面中的媒体播放状态并与后台脚本通信
 * 使用Media Session API获取媒体信息
 */

// 当前媒体状态
let currentMediaState = {
    title: '',
    artist: '',
    album: '',
    artwork: [],
    playbackState: 'none',
    duration: 0,
    position: 0
};

// 媒体元素监听器
let mediaElements = new Set();
let mediaObserver = null;
let updateTimer = null;

/**
 * 内容脚本初始化
 */
function initializeContentScript() {
    console.log('Cast2TV内容脚本已加载:', window.location.href);
    
    // 设置Media Session API监听器
    setupMediaSessionListener();
    
    // 检测现有的媒体元素
    detectExistingMediaElements();
    
    // 设置DOM变化观察器
    setupDOMObserver();
    
    // 设置消息监听器
    setupMessageListener();
    
    // 开始定期更新媒体状态
    startMediaStateUpdates();
}

/**
 * 设置Media Session API监听器
 */
function setupMediaSessionListener() {
    if ('mediaSession' in navigator) {
        // 监听媒体会话元数据变化
        const originalSetMetadata = navigator.mediaSession.setActionHandler;
        
        // 重写setActionHandler以监听变化
        navigator.mediaSession.setActionHandler = function(action, handler) {
            console.log('Media Session动作处理器设置:', action);
            return originalSetMetadata.call(this, action, handler);
        };
        
        // 监听播放状态变化
        const originalSetPlaybackState = Object.getOwnPropertyDescriptor(MediaSession.prototype, 'playbackState')?.set;
        if (originalSetPlaybackState) {
            Object.defineProperty(navigator.mediaSession, 'playbackState', {
                set: function(value) {
                    console.log('Media Session播放状态变化:', value);
                    currentMediaState.playbackState = value;
                    updateMediaState();
                    return originalSetPlaybackState.call(this, value);
                },
                get: function() {
                    return this._playbackState || 'none';
                }
            });
        }
        
        // 监听元数据变化
        const originalSetMetadataProperty = Object.getOwnPropertyDescriptor(MediaSession.prototype, 'metadata')?.set;
        if (originalSetMetadataProperty) {
            Object.defineProperty(navigator.mediaSession, 'metadata', {
                set: function(value) {
                    console.log('Media Session元数据变化:', value);
                    if (value) {
                        currentMediaState.title = value.title || '';
                        currentMediaState.artist = value.artist || '';
                        currentMediaState.album = value.album || '';
                        currentMediaState.artwork = value.artwork || [];
                    }
                    updateMediaState();
                    return originalSetMetadataProperty.call(this, value);
                },
                get: function() {
                    return this._metadata || null;
                }
            });
        }
        
        console.log('Media Session API监听器已设置');
    } else {
        console.warn('当前浏览器不支持Media Session API');
    }
}

/**
 * 检测页面中现有的媒体元素
 */
function detectExistingMediaElements() {
    const audioElements = document.querySelectorAll('audio');
    const videoElements = document.querySelectorAll('video');
    
    [...audioElements, ...videoElements].forEach(element => {
        addMediaElementListener(element);
    });
    
    console.log(`检测到 ${audioElements.length} 个音频元素和 ${videoElements.length} 个视频元素`);
}

/**
 * 为媒体元素添加事件监听器
 * @param {HTMLMediaElement} element - 媒体元素
 */
function addMediaElementListener(element) {
    if (mediaElements.has(element)) {
        return; // 已经添加过监听器
    }
    
    mediaElements.add(element);
    
    // 播放状态变化事件
    element.addEventListener('play', () => {
        console.log('媒体开始播放');
        updateMediaStateFromElement(element);
    });
    
    element.addEventListener('pause', () => {
        console.log('媒体暂停播放');
        updateMediaStateFromElement(element);
    });
    
    element.addEventListener('ended', () => {
        console.log('媒体播放结束');
        currentMediaState.playbackState = 'none';
        updateMediaState();
    });
    
    // 时间更新事件
    element.addEventListener('timeupdate', () => {
        if (!element.paused) {
            currentMediaState.position = element.currentTime;
            currentMediaState.duration = element.duration || 0;
        }
    });
    
    // 元数据加载事件
    element.addEventListener('loadedmetadata', () => {
        updateMediaStateFromElement(element);
    });
    
    console.log('已为媒体元素添加事件监听器');
}

/**
 * 从媒体元素更新媒体状态
 * @param {HTMLMediaElement} element - 媒体元素
 */
function updateMediaStateFromElement(element) {
    // 更新播放状态
    if (element.paused) {
        currentMediaState.playbackState = 'paused';
    } else {
        currentMediaState.playbackState = 'playing';
    }
    
    // 更新时间信息
    currentMediaState.position = element.currentTime || 0;
    currentMediaState.duration = element.duration || 0;
    
    // 尝试从页面获取媒体信息
    extractMediaInfoFromPage(element);
    
    updateMediaState();
}

/**
 * 从页面提取媒体信息
 * @param {HTMLMediaElement} element - 媒体元素
 */
function extractMediaInfoFromPage(element) {
    // 如果Media Session API已经提供了信息，优先使用
    if (navigator.mediaSession && navigator.mediaSession.metadata) {
        return;
    }
    
    // 尝试从页面标题获取信息
    if (!currentMediaState.title) {
        currentMediaState.title = document.title || '未知标题';
    }
    
    // 尝试从meta标签获取信息
    const ogTitle = document.querySelector('meta[property="og:title"]');
    const ogSiteName = document.querySelector('meta[property="og:site_name"]');
    const ogImage = document.querySelector('meta[property="og:image"]');
    
    if (ogTitle && !currentMediaState.title) {
        currentMediaState.title = ogTitle.content;
    }
    
    if (ogSiteName && !currentMediaState.artist) {
        currentMediaState.artist = ogSiteName.content;
    }
    
    if (ogImage && currentMediaState.artwork.length === 0) {
        currentMediaState.artwork = [{
            src: ogImage.content,
            sizes: '512x512',
            type: 'image/png'
        }];
    }
    
    // 尝试从常见的音乐播放器元素获取信息
    extractFromCommonMusicPlayers();
}

/**
 * 从常见音乐播放器提取信息
 */
function extractFromCommonMusicPlayers() {
    // YouTube
    if (window.location.hostname.includes('youtube.com')) {
        const titleElement = document.querySelector('h1.title yt-formatted-string, #container h1');
        const channelElement = document.querySelector('#upload-info #channel-name a, #owner-text a');
        
        if (titleElement && !currentMediaState.title) {
            currentMediaState.title = titleElement.textContent.trim();
        }
        
        if (channelElement && !currentMediaState.artist) {
            currentMediaState.artist = channelElement.textContent.trim();
        }
    }
    
    // Spotify Web Player
    if (window.location.hostname.includes('spotify.com')) {
        const titleElement = document.querySelector('[data-testid="now-playing-widget"] a[dir="auto"]');
        const artistElement = document.querySelector('[data-testid="now-playing-widget"] span[dir="auto"]');
        
        if (titleElement && !currentMediaState.title) {
            currentMediaState.title = titleElement.textContent.trim();
        }
        
        if (artistElement && !currentMediaState.artist) {
            currentMediaState.artist = artistElement.textContent.trim();
        }
    }
    
    // 网易云音乐
    if (window.location.hostname.includes('music.163.com')) {
        const titleElement = document.querySelector('.words .name, .f-thide');
        const artistElement = document.querySelector('.words .by, .f-thide span');
        
        if (titleElement && !currentMediaState.title) {
            currentMediaState.title = titleElement.textContent.trim();
        }
        
        if (artistElement && !currentMediaState.artist) {
            currentMediaState.artist = artistElement.textContent.trim();
        }
    }
}

/**
 * 设置DOM变化观察器
 */
function setupDOMObserver() {
    mediaObserver = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            mutation.addedNodes.forEach((node) => {
                if (node.nodeType === Node.ELEMENT_NODE) {
                    // 检查新添加的媒体元素
                    if (node.tagName === 'AUDIO' || node.tagName === 'VIDEO') {
                        addMediaElementListener(node);
                    }
                    
                    // 检查子元素中的媒体元素
                    const mediaElements = node.querySelectorAll && node.querySelectorAll('audio, video');
                    if (mediaElements) {
                        mediaElements.forEach(element => addMediaElementListener(element));
                    }
                }
            });
        });
    });
    
    mediaObserver.observe(document.body, {
        childList: true,
        subtree: true
    });
    
    console.log('DOM变化观察器已设置');
}

/**
 * 设置消息监听器
 */
function setupMessageListener() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === 'MEDIA_CONTROL_ACTION') {
            handleMediaControlAction(message.action);
            sendResponse({ success: true });
        }
        return true;
    });
}

/**
 * 处理媒体控制动作
 * @param {string} action - 控制动作
 */
function handleMediaControlAction(action) {
    console.log('收到媒体控制动作:', action);
    
    // 查找当前播放的媒体元素
    const playingElement = Array.from(mediaElements).find(element => !element.paused);
    
    if (playingElement) {
        switch (action) {
            case 'play':
                playingElement.play();
                break;
            case 'pause':
                playingElement.pause();
                break;
            case 'stop':
                playingElement.pause();
                playingElement.currentTime = 0;
                break;
            case 'seekbackward':
                playingElement.currentTime = Math.max(0, playingElement.currentTime - 10);
                break;
            case 'seekforward':
                playingElement.currentTime = Math.min(playingElement.duration, playingElement.currentTime + 10);
                break;
            default:
                console.warn('未知的媒体控制动作:', action);
        }
    } else {
        // 如果没有找到播放元素，尝试通过Media Session API控制
        if (navigator.mediaSession) {
            // 触发相应的Media Session动作
            const actionHandlers = navigator.mediaSession.actionHandlers;
            if (actionHandlers && actionHandlers[action]) {
                actionHandlers[action]();
            }
        }
    }
}

/**
 * 更新媒体状态并发送到后台脚本
 */
function updateMediaState() {
    // 发送媒体状态更新到后台脚本
    chrome.runtime.sendMessage({
        type: 'MEDIA_UPDATE',
        data: { ...currentMediaState }
    }).catch(error => {
        console.error('发送媒体状态更新失败:', error);
    });
}

/**
 * 开始定期更新媒体状态
 */
function startMediaStateUpdates() {
    // 每秒更新一次媒体状态（主要用于更新播放位置）
    updateTimer = setInterval(() => {
        const playingElement = Array.from(mediaElements).find(element => !element.paused);
        if (playingElement) {
            currentMediaState.position = playingElement.currentTime || 0;
            currentMediaState.duration = playingElement.duration || 0;
            updateMediaState();
        }
    }, 1000);
}

/**
 * 清理资源
 */
function cleanup() {
    if (mediaObserver) {
        mediaObserver.disconnect();
    }
    
    if (updateTimer) {
        clearInterval(updateTimer);
    }
    
    mediaElements.clear();
}

// 页面卸载时清理资源
window.addEventListener('beforeunload', cleanup);

// 初始化内容脚本
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeContentScript);
} else {
    initializeContentScript();
}