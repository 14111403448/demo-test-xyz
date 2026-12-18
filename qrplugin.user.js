// ==UserScript==
// @name         全局链接二维码生成器
// @namespace    http://tampermonkey.net/
// @version      2.5.0
// @description  鼠标悬停带href属性的元素显示二维码，支持得物链接转换、大小/位置/链接模式设置，按+号放大二维码至屏幕60%高度，支持油猴菜单打开设置面板
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_registerMenuCommand
// @author       LCJ
// @match        https://*.vip.vip.com/*
// @icon         https://images.icon-icons.com/5394/PNG/96/301372_qr-code-icon.png
// @require      https://cdn.jsdelivr.net/npm/qrcode@1.5.1/build/qrcode.min.js
// @downloadURL  https://14111403448.github.io/demo-test-xyz/qrplugin.user.js
// @updateURL    https://14111403448.github.io/demo-test-xyz/qrplugin.user.js
// ==/UserScript==

(function() {
    'use strict';

    // 核心配置（默认：大、右下角、原始链接）
    // 配置拉黑元素，当页面有不需要显示二维码的地方，可以在下面一行代码添加。
    const elementBlacklist = ["div.el-scrollbar__view", "div.onedp-app-sidebar", "div.onedp-app-header-inner","div.bg-sidebar"];
    const qrCache = new Map();
    let currentLinkElement = null;
    const offset = 10;
    const BASE_QR_SIZE = 120;
    const DEFAULT_CONFIG = {
        size: 100,    
        position: 'rightBottom',
        linkMode: 'original'
    };
    let isSettingOpen = false;
    let isDraggingModal = false;
    let modalDragOffset = { x: 0, y: 0 };
    let isQRCodeZoomed = false;
    let cancelZoomHandler = null;
    let previewElement = null;
    let previewOffsetX = 0;
    let previewOffsetY = 0;

    // 创建二维码容器
    const qrContainer = document.createElement('div');
    qrContainer.id = 'global-qr-container';
    qrContainer.style.cssText = `
        position: fixed;
        z-index: 9999;
        background: white;
        padding: 10px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        display: none;
        pointer-events: none;
        transition: opacity 0.15s ease;
    `;
    const qrImg = document.createElement('img');
    qrContainer.appendChild(qrImg);
    document.body.appendChild(qrContainer);

    // 核心样式
    GM_addStyle(`
        .vip-qr-settings-modal {
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            z-index: 10000;
            width: 360px;
            max-width: calc(100vw - 32px);
            max-height: calc(100vh - 48px);
            display: flex;
            flex-direction: column;
            background: #fff;
            border-radius: 16px;
            box-shadow: 0 24px 60px rgba(15, 23, 42, 0.22), 0 4px 16px rgba(15, 23, 42, 0.08);
            overflow: hidden;
            color: #1f2937;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            animation: vip-qr-modal-in 0.18s ease-out;
        }
        .vip-qr-settings-modal *,
        .vip-qr-settings-modal *::before,
        .vip-qr-settings-modal *::after {
            box-sizing: border-box;
        }
        .vip-qr-settings-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            padding: 16px 20px;
            background: linear-gradient(180deg, #f8fafc 0%, #ffffff 100%);
            border-bottom: 1px solid #eef2f7;
            cursor: move;
            user-select: none;
        }
        .vip-qr-settings-modal.dragging .vip-qr-settings-header {
            cursor: grabbing;
        }
        .vip-qr-settings-title {
            margin: 0;
            font-size: 16px;
            font-weight: 600;
            color: #0f172a;
            line-height: 1.4;
        }
        .vip-qr-settings-close {
            flex: 0 0 auto;
            width: 28px;
            height: 28px;
            padding: 0;
            border: none;
            border-radius: 8px;
            background: transparent;
            color: #94a3b8;
            cursor: pointer;
            position: relative;
            transition: background 0.15s, color 0.15s;
        }
        .vip-qr-settings-close:hover {
            background: #eef2f7;
            color: #475569;
        }
        .vip-qr-settings-close::before,
        .vip-qr-settings-close::after {
            content: '';
            position: absolute;
            top: 50%;
            left: 50%;
            width: 13px;
            height: 2px;
            border-radius: 1px;
            background: currentColor;
        }
        .vip-qr-settings-close::before {
            transform: translate(-50%, -50%) rotate(45deg);
        }
        .vip-qr-settings-close::after {
            transform: translate(-50%, -50%) rotate(-45deg);
        }
        .vip-qr-settings-body {
            padding: 16px 20px 4px;
            overflow-y: auto;
        }
        .vip-qr-settings-group {
            margin-bottom: 16px;
        }
        .vip-qr-settings-label {
            display: block;
            margin-bottom: 8px;
            font-size: 12px;
            font-weight: 600;
            letter-spacing: 0.02em;
            color: #64748b;
        }
        .vip-qr-settings-options {
            display: flex;
            gap: 4px;
            padding: 4px;
            background: #f1f5f9;
            border-radius: 10px;
        }
        .vip-qr-settings-option {
            flex: 1;
            padding: 7px 10px;
            border-radius: 8px;
            font-size: 13px;
            text-align: center;
            color: #64748b;
            cursor: pointer;
            user-select: none;
            white-space: nowrap;
            transition: all 0.16s ease;
        }
        .vip-qr-settings-option:hover {
            color: #334155;
        }
        .vip-qr-settings-option.active {
            background: #fff;
            color: #2563eb;
            font-weight: 600;
            box-shadow: 0 1px 4px rgba(15, 23, 42, 0.12);
        }
        .vip-qr-settings-actions {
            display: flex;
            gap: 10px;
            padding: 14px 20px 18px;
            border-top: 1px solid #eef2f7;
            background: #fff;
        }
        .vip-qr-settings-btn {
            flex: 1;
            padding: 9px 16px;
            border-radius: 10px;
            border: none;
            cursor: pointer;
            font-size: 13px;
            font-weight: 600;
            font-family: inherit;
            transition: all 0.15s ease;
        }
        .vip-qr-settings-save {
            background: #2563eb;
            color: #fff;
            box-shadow: 0 4px 12px rgba(37, 99, 235, 0.28);
        }
        .vip-qr-settings-save:hover {
            background: #1d4ed8;
        }
        .vip-qr-settings-save:active {
            transform: translateY(1px);
        }
        .vip-qr-settings-cancel {
            background: #f1f5f9;
            color: #475569;
        }
        .vip-qr-settings-cancel:hover {
            background: #e2e8f0;
        }
        @keyframes vip-qr-modal-in {
            from { opacity: 0; transform: translate(-50%, -47%) scale(0.96); }
            to { opacity: 1; transform: translate(-50%, -50%) scale(1); }
        }
        .vip-qr-preview {
            position: fixed;
            display: flex;
            align-items: center;
            justify-content: center;
            border: 2px dashed #3b82f6;
            border-radius: 12px;
            background: rgba(59, 130, 246, 0.06);
            z-index: 9998;
            cursor: move;
            transition: width 0.2s, height 0.2s;
            box-sizing: border-box;
        }
        .vip-qr-preview-label {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            font-size: 12px;
            font-weight: 600;
            color: #3b82f6;
            user-select: none;
            pointer-events: none;
        }
        html.vip-qr-dragging,
        html.vip-qr-dragging * {
            user-select: none !important;
            -webkit-user-select: none !important;
            cursor: grabbing !important;
        }
        .vip-qr-mask {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(15, 23, 42, 0.42);
            backdrop-filter: blur(2px);
            z-index: 9997;
            pointer-events: auto;
            cursor: pointer;
            animation: vip-qr-fade-in 0.18s ease-out;
        }
        @keyframes vip-qr-fade-in {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        .vip-qr-toast {
            position: fixed;
            top: 24px;
            left: 50%;
            transform: translate(-50%, -8px);
            padding: 9px 18px;
            border-radius: 10px;
            background: rgba(15, 23, 42, 0.9);
            color: #fff;
            font-size: 13px;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
            box-shadow: 0 8px 24px rgba(15, 23, 42, 0.22);
            z-index: 10003;
            opacity: 0;
            transition: opacity 0.2s ease, transform 0.2s ease;
            pointer-events: none;
        }
        .vip-qr-toast.show {
            opacity: 1;
            transform: translate(-50%, 0);
        }
        .vip-qr-toast.vip-qr-toast-error {
            background: rgba(220, 38, 38, 0.94);
        }
    `);

    // 轻提示
    function showToast(message, isError) {
        document.querySelectorAll('.vip-qr-toast').forEach(el => el.remove());
        const toast = document.createElement('div');
        toast.className = `vip-qr-toast${isError ? ' vip-qr-toast-error' : ''}`;
        toast.textContent = message;
        document.body.appendChild(toast);
        requestAnimationFrame(() => toast.classList.add('show'));
        setTimeout(() => {
            toast.classList.remove('show');
            setTimeout(() => toast.remove(), 200);
        }, 1800);
    }

    // 工具函数
    const isElementBlacklisted = element => elementBlacklist.some(selector => element.closest(selector));

    // 得物链接转换
    const convertDewuLink = url => {
        if (url.includes('www.dewu.com/product-detail.html')) {
            try {
                const parsedUrl = new URL(url);
                const spuId = parsedUrl.searchParams.get('spuId');
                const skuId = parsedUrl.searchParams.get('skuId');
                if (spuId && skuId) return `https://cdn-m.dewu.com/router/product/ProductDetail?sourceName=pc&spuId=${spuId}&skuId=${skuId}`;
            } catch (e) { console.error('得物链接转换失败:', e); }
        }
        return url;
    };

    // 验证URL有效性
    const isValidUrl = url => {
        try { new URL(url); return true; }
        catch (e) {
            if (url.startsWith('//')) return true;
            try { new URL('http://' + url); return true; } catch (e2) { return false; }
        }
    };

    // 清理过期缓存
    const cleanExpiredCache = () => {
        const now = Date.now();
        qrCache.forEach(({ timestamp }, key) => now - timestamp > 30 * 60 * 1000 && qrCache.delete(key));
    };

    // 计算二维码实际尺寸
    const getQrActualSize = () => {
        const sizeRatio = { 60: 1.0, 80: 1.2, 100: 1.44 }[getConfig().size];
        return Math.floor(BASE_QR_SIZE * sizeRatio);
    };

    // 优化链接
    const optimizeUrl = originalUrl => {
        try {
            const url = new URL(originalUrl);
            const params = new URLSearchParams(url.search);

            if (url.hostname.includes('tmall.com') || url.hostname.includes('taobao.com')) {
                const essentialParams = new URLSearchParams();
                params.has('id') && essentialParams.append('id', params.get('id'));
                params.has('skuId') && essentialParams.append('skuId', params.get('skuId'));
                url.search = essentialParams.toString();
                return url.toString();
            }

            ['spm', 'mi_id', 'upStreamPrice', 'from', 'rk3s', 'rrcfp', 'x-orig-authkey', 'x-orig-expires'].forEach(key => params.delete(key));
            url.search = params.toString();
            return url.toString();
        } catch (e) {
            console.warn('链接优化失败，使用原始链接:', e);
            return originalUrl;
        }
    };

    const convertToDeepLink = (originalUrl) => {
        try {
            // 1. 淘宝/天猫 严格转换规则
            if (originalUrl.includes("taobao.com/item.htm") || originalUrl.includes("tmall.com/item.htm")) {
                return originalUrl.replace("https://", "taobao://");
            }

            // 2. 京东 严格转换规则
            if (originalUrl.includes("item.jd.com/")) {
                const idMatch = originalUrl.match(/item\.jd\.com\/(\d+)\.html/);
                if (idMatch && idMatch[1]) {
                    const goodsId = idMatch[1];
                    return `openApp.jdMobile://virtual?params=%7B%22category%22:%22jump%22,%22des%22:%22productDetail%22,%22skuId%22:%22${goodsId}%22%7D`;
                }
            }

            // 3. 其他链接不处理
            return originalUrl;
        } catch (e) {
            console.warn("深度链接转换失败", e);
            return originalUrl;
        }
    };

    // 获取/保存配置
    const getConfig = () => GM_getValue('qrConfig', DEFAULT_CONFIG);
    const saveConfig = config => GM_setValue('qrConfig', config);

    // 计算二维码容器位置
    const calculatePosition = targetElement => {
        const config = getConfig();
        const customPos = GM_getValue('qrCustomPos');
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const margin = 25;
        const qrContainerSize = getQrActualSize() + 20;

        if (config.position === 'elementNear') {
            const rect = targetElement.getBoundingClientRect();
            let left = rect.left + (rect.width - qrContainerSize) / 2;
            let top = rect.bottom + offset;

            if (top + qrContainerSize > viewportHeight) top = rect.top - qrContainerSize - offset;
            if (top < 0) {
                left = rect.right + offset;
                top = rect.top + (rect.height - qrContainerSize) / 2;
            }
            if (left + qrContainerSize > viewportWidth) {
                left = rect.left - qrContainerSize - offset;
                top = rect.top + (rect.height - qrContainerSize) / 2;
            }

            left = left < offset ? offset : left;
            top = top < offset ? offset : top;
            left = left + qrContainerSize > viewportWidth ? viewportWidth - qrContainerSize - offset : left;
            top = top + qrContainerSize > viewportHeight ? viewportHeight - qrContainerSize - margin : top;

            return { left, top };
        }

        if (config.position === 'leftBottom') {
            return { left: margin, top: viewportHeight - qrContainerSize - margin };
        }

        if (config.position === 'rightBottom') {
            return { left: viewportWidth - qrContainerSize - margin, top: viewportHeight - qrContainerSize - margin };
        }

        if (config.position === 'custom' && customPos) {
            let left = customPos.left;
            let top = customPos.top;
            left = left < 0 ? 0 : left;
            top = top < 0 ? 0 : top;
            left = left + qrContainerSize > viewportWidth ? viewportWidth - qrContainerSize : left;
            top = top + qrContainerSize > viewportHeight ? viewportHeight - qrContainerSize : top;
            return { left, top };
        }

        return { left: viewportWidth - qrContainerSize - margin, top: viewportHeight - qrContainerSize - margin };
    };

    // 显示二维码
    const showQRCodeForElement = element => {
        if (isElementBlacklisted(element)) {
            hideQRCode();
            return;
        }

        let href = element.href;
        if (!href || !isValidUrl(href)) {
            hideQRCode();
            return;
        }

        href = convertDewuLink(href);
        const config = getConfig();

        // 根据链接模式处理
        if (config.linkMode === 'optimized') {
            href = optimizeUrl(href);
        } else if (config.linkMode === 'deep') {
            href = convertToDeepLink(href);
        }

        const qrActualSize = getQrActualSize();
        const cacheKey = `${href}_${qrActualSize}`;
        const cached = qrCache.get(cacheKey);

        if (cached) {
            qrImg.src = cached.dataUrl;
            qrImg.style.width = `${qrActualSize}px`;
            qrImg.style.height = `${qrActualSize}px`;
            qrCache.set(cacheKey, { ...cached, timestamp: Date.now() });
            positionAndShowQRCode(element);
            return;
        }

        QRCode.toDataURL(href, { width: qrActualSize, margin: 1 })
            .then(dataUrl => {
                qrImg.src = dataUrl;
                qrImg.style.width = `${qrActualSize}px`;
                qrImg.style.height = `${qrActualSize}px`;
                qrCache.set(cacheKey, { dataUrl, timestamp: Date.now(), size: qrActualSize });
                positionAndShowQRCode(element);
                cleanExpiredCache();
            })
            .catch(error => {
                console.error('二维码生成失败:', error);
                hideQRCode();
            });
    };

    // 定位并显示二维码
    const positionAndShowQRCode = element => {
        const { left, top } = calculatePosition(element);
        qrContainer.style.left = `${left}px`;
        qrContainer.style.top = `${top}px`;
        qrContainer.style.display = 'block';
    };

    // 隐藏二维码
    const hideQRCode = () => {
        qrContainer.style.display = 'none';
        qrImg.src = '';
        currentLinkElement = null;
    };

    // 放大二维码
    const zoomQRCode = () => {
        if (!qrImg.src || qrContainer.style.display === 'none' || isQRCodeZoomed) return;

        // 创建遮罩层
        const mask = document.createElement('div');
        mask.className = 'vip-qr-mask';
        document.body.appendChild(mask);

        // 核心修改：设置二维码高度为屏幕高度的60%，宽度同高保持正方形
        const screenHeight = window.innerHeight;
        const zoomedHeight = Math.floor(screenHeight * 0.6); 
        const zoomedWidth = zoomedHeight; 

        // 创建放大的二维码容器
        const zoomedContainer = document.createElement('div');
        zoomedContainer.id = 'zoomed-qr-container';
        zoomedContainer.style.cssText = `
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            z-index: 9998;
            background: white;
            padding: 20px;
            border-radius: 12px;
            box-shadow: 0 8px 30px rgba(0,0,0,0.3);
            pointer-events: auto;
            max-height: 90vh;
            overflow: hidden;
        `;

        // 创建放大的二维码图片
        const zoomedImg = document.createElement('img');
        zoomedImg.src = qrImg.src;
        zoomedImg.style.width = `${zoomedWidth}px`;
        zoomedImg.style.height = `${zoomedHeight}px`;
        zoomedImg.style.objectFit = 'contain';

        zoomedContainer.appendChild(zoomedImg);
        document.body.appendChild(zoomedContainer);

        isQRCodeZoomed = true;

        // 点击遮罩层关闭放大
        const closeZoom = () => {
            zoomedContainer.remove();
            mask.remove();
            isQRCodeZoomed = false;
            window.removeEventListener('keydown', closeOnEsc);
            cancelZoomHandler = null;
        };

        cancelZoomHandler = closeZoom;
        mask.addEventListener('click', closeZoom);

        // 按ESC键关闭放大
        const closeOnEsc = (e) => {
            if (e.key === 'Escape' && isQRCodeZoomed) {
                closeZoom();
            }
        };
        window.addEventListener('keydown', closeOnEsc);
    };

    // 取消放大（供打开设置面板时调用）
    const cancelZoom = () => {
        if (cancelZoomHandler) {
            cancelZoomHandler();
            return;
        }
        document.querySelectorAll('#zoomed-qr-container').forEach(el => el.remove());
        isQRCodeZoomed = false;
    };

    // 创建预览框
    const createPreviewBox = (sizeLevel, position) => {
        const preview = document.createElement('div');
        preview.className = 'vip-qr-preview';
        const sizeRatio = { 60: 1.0, 80: 1.2, 100: 1.44 }[sizeLevel];
        const size = Math.floor(BASE_QR_SIZE * sizeRatio);
        const margin = 25;

        preview.style.width = `${size}px`;
        preview.style.height = `${size}px`;
        preview.innerHTML = '<span class="vip-qr-preview-label">预览</span>';

        if (position === 'elementNear') {
            preview.style.left = `${(window.innerWidth - size) / 2}px`;
            preview.style.top = `${(window.innerHeight - size) / 2}px`;
        } else if (position === 'leftBottom') {
            preview.style.left = `${margin}px`;
            preview.style.bottom = `${margin}px`;
        } else if (position === 'rightBottom') {
            preview.style.right = `${margin}px`;
            preview.style.bottom = `${margin}px`;
        } else {
            const savedPos = GM_getValue('qrCustomPos');
            if (savedPos) {
                preview.style.left = `${savedPos.left}px`;
                preview.style.top = `${savedPos.top}px`;
            } else {
                preview.style.right = '25px';
                preview.style.bottom = '25px';
            }
        }

        preview.dataset.draggable = position === 'custom' ? '1' : '0';
        document.body.appendChild(preview);

        return preview;
    };

    // 关闭设置面板 UI
    const closeSettingsModalUI = () => {
        document.querySelectorAll('.vip-qr-settings-modal, .vip-qr-preview').forEach(el => el.remove());
        document.querySelectorAll('.vip-qr-mask').forEach(el => el.remove());
        document.documentElement.classList.remove('vip-qr-dragging');
        isSettingOpen = false;
        isDraggingModal = false;
    };

    // 创建设置界面
    const createSettingsModal = () => {
        if (isSettingOpen) return;
        closeSettingsModalUI();
        cancelZoom();
        hideQRCode();
        isSettingOpen = true;

        const mask = document.createElement('div');
        mask.className = 'vip-qr-mask';
        document.body.appendChild(mask);

        const config = getConfig();
        const modal = document.createElement('div');
        modal.className = 'vip-qr-settings-modal';
        modal.innerHTML = `
            <div class="vip-qr-settings-header">
                <h3 class="vip-qr-settings-title">二维码设置</h3>
                <button type="button" class="vip-qr-settings-close" title="关闭" aria-label="关闭"></button>
            </div>
            <div class="vip-qr-settings-body">
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">大小</label>
                    <div class="vip-qr-settings-options size-options">
                        <div class="vip-qr-settings-option ${config.size === 100 ? 'active' : ''}" data-size="100">大</div>
                        <div class="vip-qr-settings-option ${config.size === 80 ? 'active' : ''}" data-size="80">中</div>
                        <div class="vip-qr-settings-option ${config.size === 60 ? 'active' : ''}" data-size="60">小</div>
                    </div>
                </div>
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">位置</label>
                    <div class="vip-qr-settings-options position-options">
                        <div class="vip-qr-settings-option ${config.position === 'elementNear' ? 'active' : ''}" data-position="elementNear">链接附近</div>
                        <div class="vip-qr-settings-option ${config.position === 'leftBottom' ? 'active' : ''}" data-position="leftBottom">左下角</div>
                        <div class="vip-qr-settings-option ${config.position === 'rightBottom' ? 'active' : ''}" data-position="rightBottom">右下角</div>
                        <div class="vip-qr-settings-option ${config.position === 'custom' ? 'active' : ''}" data-position="custom">自定义</div>
                    </div>
                </div>
                <div class="vip-qr-settings-group">
                    <label class="vip-qr-settings-label">链接模式</label>
                    <div class="vip-qr-settings-options link-mode-options">
                        <div class="vip-qr-settings-option ${config.linkMode === 'original' ? 'active' : ''}" data-mode="original">原始链接</div>
                        <div class="vip-qr-settings-option ${config.linkMode === 'optimized' ? 'active' : ''}" data-mode="optimized">优化链接</div>
                        <div class="vip-qr-settings-option ${config.linkMode === 'deep' ? 'active' : ''}" data-mode="deep">深度链接</div>
                    </div>
                </div>
            </div>
            <div class="vip-qr-settings-actions">
                <button type="button" class="vip-qr-settings-btn vip-qr-settings-cancel">取消</button>
                <button type="button" class="vip-qr-settings-btn vip-qr-settings-save">保存设置</button>
            </div>
        `;
        document.body.appendChild(modal);

        let preview = createPreviewBox(config.size, config.position);

        let currentSize = config.size;
        let currentPosition = config.position;
        let currentLinkMode = config.linkMode;

        // 大小选项逻辑
        modal.querySelectorAll('.size-options .vip-qr-settings-option').forEach(option => {
            option.addEventListener('click', () => {
                modal.querySelectorAll('.size-options .vip-qr-settings-option').forEach(o => o.classList.remove('active'));
                option.classList.add('active');
                currentSize = parseInt(option.getAttribute('data-size'));
                preview?.remove();
                preview = createPreviewBox(currentSize, currentPosition);
            });
        });

        // 位置选项逻辑
        modal.querySelectorAll('.position-options .vip-qr-settings-option').forEach(option => {
            option.addEventListener('click', () => {
                modal.querySelectorAll('.position-options .vip-qr-settings-option').forEach(o => o.classList.remove('active'));
                option.classList.add('active');
                currentPosition = option.getAttribute('data-position');
                preview?.remove();
                preview = createPreviewBox(currentSize, currentPosition);
            });
        });

        // 链接模式选项逻辑
        modal.querySelectorAll('.link-mode-options .vip-qr-settings-option').forEach(option => {
            option.addEventListener('click', () => {
                modal.querySelectorAll('.link-mode-options .vip-qr-settings-option').forEach(o => o.classList.remove('active'));
                option.classList.add('active');
                currentLinkMode = option.getAttribute('data-mode');
            });
        });

        const closeModal = () => {
            modal.remove();
            preview?.remove();
            mask.remove();
            isSettingOpen = false;
            isDraggingModal = false;
            document.documentElement.classList.remove('vip-qr-dragging');
        };

        // 保存按钮逻辑
        modal.querySelector('.vip-qr-settings-save').addEventListener('click', () => {
            const newConfig = {
                size: currentSize,
                position: currentPosition,
                linkMode: currentLinkMode
            };

            if (newConfig.position === 'custom' && preview) {
                const rect = preview.getBoundingClientRect();
                GM_setValue('qrCustomPos', { left: rect.left, top: rect.top });
            }

            saveConfig(newConfig);
            if (currentLinkElement && qrContainer.style.display === 'block') {
                showQRCodeForElement(currentLinkElement);
            }

            closeModal();
            showToast('设置已保存');
            console.log('二维码设置已保存');
        });

        // 取消 / 关闭 / 遮罩点击
        modal.querySelector('.vip-qr-settings-cancel').addEventListener('click', closeModal);
        modal.querySelector('.vip-qr-settings-close').addEventListener('click', closeModal);
        mask.addEventListener('click', closeModal);
    };

    // 设置面板 / 预览框 拖拽逻辑
    document.addEventListener('mousedown', (e) => {
        // 设置面板拖拽（仅标题栏）
        const modalHeader = e.target.closest('.vip-qr-settings-header');
        if (modalHeader && !e.target.closest('.vip-qr-settings-close')) {
            const modal = modalHeader.closest('.vip-qr-settings-modal');
            if (modal) {
                e.preventDefault();
                const rect = modal.getBoundingClientRect();
                modalDragOffset.x = e.clientX - rect.left;
                modalDragOffset.y = e.clientY - rect.top;
                modal.style.transform = 'none';
                modal.style.left = `${rect.left}px`;
                modal.style.top = `${rect.top}px`;
                modal.classList.add('dragging');
                isDraggingModal = true;
                document.documentElement.classList.add('vip-qr-dragging');
            }
        }

        // 预览框拖拽（仅自定义位置时）
        const preview = e.target.closest('.vip-qr-preview');
        if (preview && preview.dataset.draggable === '1') {
            e.preventDefault();
            previewElement = preview;
            const rect = preview.getBoundingClientRect();
            previewOffsetX = e.clientX - rect.left;
            previewOffsetY = e.clientY - rect.top;
            preview.style.cursor = 'grabbing';
            document.documentElement.classList.add('vip-qr-dragging');
        }
    });

    document.addEventListener('mousemove', (e) => {
        if (isDraggingModal) {
            const modal = document.querySelector('.vip-qr-settings-modal');
            if (modal) {
                modal.style.left = `${e.clientX - modalDragOffset.x}px`;
                modal.style.top = `${e.clientY - modalDragOffset.y}px`;
            }
        }

        if (previewElement) {
            const x = e.clientX - previewOffsetX;
            const y = e.clientY - previewOffsetY;
            previewElement.style.left = `${x}px`;
            previewElement.style.top = `${y}px`;
            previewElement.style.right = 'auto';
            previewElement.style.bottom = 'auto';
        }
    });

    document.addEventListener('mouseup', () => {
        if (isDraggingModal) {
            isDraggingModal = false;
            const modal = document.querySelector('.vip-qr-settings-modal');
            if (modal) {
                modal.classList.remove('dragging');
            }
        }

        if (previewElement) {
            previewElement.style.cursor = '';
            previewElement = null;
        }
        document.documentElement.classList.remove('vip-qr-dragging');
    });

    // 事件监听
    document.addEventListener('mouseenter', (event) => {
        const targetElement = event.target.closest('[href]');
        if (!targetElement || currentLinkElement === targetElement) return;
        currentLinkElement = targetElement;
        showQRCodeForElement(targetElement);
    }, true);

    document.addEventListener('mouseleave', (event) => {
        const targetElement = event.target.closest('[href]');
        if (targetElement && currentLinkElement === targetElement && !targetElement.contains(event.relatedTarget)) {
            hideQRCode();
        }
    }, true);

    window.addEventListener('resize', () => {
        if (currentLinkElement && qrContainer.style.display === 'block') {
            const { left, top } = calculatePosition(currentLinkElement);
            qrContainer.style.left = `${left}px`;
            qrContainer.style.top = `${top}px`;
        }
    });

    // 设置快捷键
    window.addEventListener('keydown', (event) => {
        if (event.altKey && event.key === 'p') {
            event.preventDefault();
            if (isSettingOpen) return;
            createSettingsModal();
        }

        if (event.key === 'Escape' && isSettingOpen) {
            event.preventDefault();
            closeSettingsModalUI();
        }

        // 按+号键放大二维码
        if ((event.key === '+' || (event.key === '=' && event.shiftKey)) && !isSettingOpen) {
            event.preventDefault();
            zoomQRCode();
        }
    });

    // 油猴菜单：仅「设置」一项
    const openSettingsFromMenu = () => {
        if (isSettingOpen) return;
        createSettingsModal();
    };

    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('二维码设置', openSettingsFromMenu);
    }

    // 定时清理缓存
    setInterval(cleanExpiredCache, 10 * 60 * 1000);

    console.log('全局链接二维码脚本 v2.5.0 初始化完成：按Alt+P或油猴菜单打开设置，生成二维码后按+号放大至屏幕60%高度');
})();
