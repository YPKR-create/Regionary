# Changelog

Download only from the [Releases](../../releases) page.
Releases 페이지에서만 받으세요.

Version numbers: the middle number goes up for new features (1.7 → 1.8), and the last number goes up for fixes only (1.8.0 → 1.8.1).
버전 번호: 새 기능이 들어가면 가운데 숫자를 올리고(1.7 → 1.8), 고치기만 하면 끝 숫자를 올려요(1.8.0 → 1.8.1).

## 1.8.0 (2026-12-03)

### Added · 추가
- English UI. At first the panel follows your browser language (Korean or English). Switch with KO / EN next to "Map connected", and the choice is remembered.
  영어 화면. 처음엔 브라우저 언어를 따르고(한국어 또는 영어), "지도 연결됨" 옆 KO / EN으로 바꾸면 기억해요.
- The extension name, description and toolbar tooltip follow the browser language.
  확장 이름·설명·툴바 아이콘 설명이 브라우저 언어를 따라요.

### Changed · 바뀜
- Korean position text now says "타일 (…) 픽셀 (…)" like the site, instead of "타일 (…) 안의 (…)".
  한국어 위치 표기를 사이트처럼 "타일 (…) 픽셀 (…)"로 바꿨어요.
- The panel title is "리저너리 · Regionary" in Korean and "Regionary · 리저너리" in English.
  패널 제목은 한국어일 때 "리저너리 · Regionary", 영어일 때 "Regionary · 리저너리"예요.

## 1.7.0 (2026-12-02)

First release on GitHub. GitHub에 처음 올리는 버전이에요.

### Added · 추가
- Compare with your guide: reads the guide loaded on the site and shows pixels that differ from the canvas. You can save only those pixels.
  띄운 도안과 비교: 사이트에 띄운 도안을 읽어 캔버스와 다른 칸을 보여주고, 그 칸만 저장할 수 있어요.
- Save as a `.you` guide that loads in the right place. File names start with `RGNY_` and the save time.
  제자리에 불러오는 `.you` 도안으로 저장. 파일 이름은 `RGNY_`와 저장 시각으로 시작해요.
- Show or hide the panel with × or the toolbar icon.
  × 버튼과 툴바 아이콘으로 패널 켜고 끄기.
- Warning when a side of the region is 1000 pixels or more.
  구역 한 변이 1000칸 이상이면 경고.

### Changed · 바뀜
- Fill methods are now Copy, Blend and Majority, each with a short description. The old auto mode and re-dithering were removed.
  메우기 방식을 베끼기 / 섞기 / 다수결로 바꾸고 각각 설명을 붙였어요. 예전의 자동 판정과 다시 디더링하기는 뺐어요.
- Tiles are reused for 30 seconds, so resizing the region does not download every tile again. "다시 불러오기" always downloads fresh tiles.
  타일을 30초 동안 다시 써서, 구역 크기를 바꿀 때 타일을 전부 새로 받지 않아요. "다시 불러오기"는 언제나 새로 받아요.
- Guide comparison allows up to 4096 pixels per side. Picking a region stays at 2048.
  도안 비교는 한 변 4096칸까지 돼요. 직접 고르기는 2048칸 그대로예요.

### Fixed · 고침
- The map overlay no longer covers the site's palette window, Place bar and buttons.
  지도 위 표시가 사이트의 팔레트 창, Place 막대, 버튼을 가리지 않아요.
- The overlay now follows the map even after the site recreates the map (for example after reconnecting to the server).
  사이트가 지도를 새로 만들어도(서버 재연결 등) 표시가 지도를 따라가요.
- The hover info updates right after a brush stroke.
  붓질한 뒤 마우스 위치 정보가 바로 바뀌어요.

## 1.6 and earlier · 1.6 이전

Shared privately before the GitHub release.
GitHub에 올리기 전에 따로 나눠 쓰던 버전이에요.
