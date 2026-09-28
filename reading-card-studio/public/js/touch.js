// 移动端触摸手势与弹性抽屉交互引擎 (Touch Gestures & Sheet Physics)
// 纯原生 JavaScript，零 npm 依赖，专为 iOS/Android 移动端沉浸式交互打造

function rcsCalculateTouchDelta(start, current) {
  return {
    dx: (current.clientX || 0) - (start.clientX || 0),
    dy: (current.clientY || 0) - (start.clientY || 0),
  };
}

function rcsShouldDismissDrawer(deltaY, threshold = 60) {
  return typeof deltaY === 'number' && deltaY >= threshold;
}

function rcsInitDrawerTouchDismiss(drawerEl, handleEl, onClose) {
  if (!drawerEl) return null;
  const trigger = handleEl || drawerEl.querySelector('.drawer-drag-handle') || drawerEl.querySelector('.drawer-header');
  if (!trigger) return null;

  let startY = 0;
  let startX = 0;
  let currentY = 0;
  let isDragging = false;

  trigger.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    startY = e.touches[0].clientY;
    startX = e.touches[0].clientX;
    currentY = startY;
    isDragging = true;
    drawerEl.style.transition = 'none';
  }, { passive: true });

  trigger.addEventListener('touchmove', (e) => {
    if (!isDragging || e.touches.length !== 1) return;
    currentY = e.touches[0].clientY;
    const deltaY = currentY - startY;
    const deltaX = e.touches[0].clientX - startX;

    // 仅响应向下拖拽且纵向位移大于横向
    if (deltaY > 0 && Math.abs(deltaY) > Math.abs(deltaX)) {
      // 阻尼弹性位移效果
      const translateY = Math.min(deltaY * 0.85, 360);
      drawerEl.style.transform = `translateY(${translateY}px)`;
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });

  const onTouchEnd = () => {
    if (!isDragging) return;
    isDragging = false;
    drawerEl.style.transition = 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1)';
    const deltaY = currentY - startY;

    if (rcsShouldDismissDrawer(deltaY, 65)) {
      drawerEl.style.transform = 'translateY(100%)';
      setTimeout(() => {
        drawerEl.style.transform = '';
        drawerEl.style.transition = '';
        if (typeof onClose === 'function') onClose();
      }, 220);
    } else {
      drawerEl.style.transform = 'translateY(0)';
      setTimeout(() => {
        drawerEl.style.transform = '';
        drawerEl.style.transition = '';
      }, 240);
    }
  };

  trigger.addEventListener('touchend', onTouchEnd, { passive: true });
  trigger.addEventListener('touchcancel', onTouchEnd, { passive: true });

  return { destroy: () => {} };
}

// 供浏览器端与 Node.js 自动化测试沙箱复用
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    rcsCalculateTouchDelta,
    rcsShouldDismissDrawer,
    rcsInitDrawerTouchDismiss,
  };
}
