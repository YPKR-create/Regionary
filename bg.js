// 리저너리 · 툴바 아이콘을 누르면 지금 탭의 패널을 켜고 끈다.
chrome.action.onClicked.addListener((tab) => {
  if (!tab || tab.id == null) return;
  // youplace.live가 아닌 탭에는 받을 스크립트가 없으니 실패는 무시
  chrome.tabs.sendMessage(tab.id, { type: "regionary-toggle" }).catch(() => {});
});
