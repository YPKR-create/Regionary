// 리저너리 · 확장 쪽 메시지를 지도 쪽 코드(content.js, MAIN 세계)에 전한다.
chrome.runtime.onMessage.addListener((m) => {
  if (m && m.type === "regionary-toggle") document.dispatchEvent(new CustomEvent("regionary:toggle"));
});
