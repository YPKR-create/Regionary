# Regionary · 리저너리

A Chrome extension that helps you fix griefed art on [YouPlace](https://youplace.live).

**It never places pixels.** It only shows you what to paint. You still paint every pixel by hand.

<img width="576" alt="Griefed art restored by Regionary" src="https://github.com/user-attachments/assets/427e39c4-63ec-441a-a102-d20f5d0da3dd" />

**Download it only from the [Releases](../../releases) page of this repository.** Files shared anywhere else may not match this code.

[한국어 설명은 아래에 있어요.](#한국어)

## What it does

Regionary has two modes.

**Compare guide** (for art that has a guide)
Load your guide on the site as usual and set its position. Then press "Load guide from site" in Regionary. It compares the guide with the canvas pixel by pixel and shows the pixels that are wrong. You can remove pixels you want to leave alone with the brush, for example spots covered by another artwork.

**Pick area** (for art without a guide)
Select the damaged area on the map and click the griefing line to pick its color. Regionary fills that line using the pixels around it. There are three fill methods.

- Copy (default): copies the color of the nearby pixel whose surroundings look the most similar. Works best on most art, including dithered art.
- Blend: averages the colors around the line. Good for thin lines on smooth art.
- Majority: uses the most common color around the line. Good for flat colors and small pixel art.

In both modes, the result is shown as an overlay on the map. You can save it as a `.you` guide that loads in the right place on the site, or as a PNG.

<img alt="How to use Regionary" src="https://github.com/user-attachments/assets/80c4d4a9-c309-413b-8361-8e1571b049ab" />

## Language

The panel is in Korean and English. At first it follows your browser language: Korean if your browser is in Korean, English otherwise. You can switch with **KO / EN** next to "Map connected" on the panel, and Regionary remembers your choice.

## What it does not do

- It does not place pixels or click anything on the canvas.
- It does not use AI or machine learning. It only copies or averages pixels that are already on the canvas, or compares them with your guide.
- It does not change your saved guide. It only reads it from your own browser.
- It does not send your data anywhere.

## How accurate is it?

I made fake griefing lines on real guides and checked how close the filled pixels were to the original.

<img alt="Fill test results" src="https://github.com/user-attachments/assets/3a10b8d3-6c8b-433d-a2c1-63f8b57d2ada" />

## Questions

<img alt="Regionary FAQ" src="https://github.com/user-attachments/assets/1f8a2fbf-3896-4b16-85de-a0c9b61b504d" />

## Network and storage

- It loads canvas tiles from `backend.youplace.live`, the same public tiles the site loads. It loads them only when you press a button or resize the region, and reuses them for 30 seconds.
- It loads fonts from Google Fonts.
- It reads the guide the site saved in your browser (IndexedDB `YouPlaceGuides`). Read only.
- It saves two settings in your browser: whether the panel is closed, and the language you chose.
- It asks for no extra browser permissions. It only runs on `youplace.live`.

## Install

1. Go to [Releases](../../releases/latest) and download **Source code (zip)** of the latest version. GitHub makes this file directly from this repository, so it always matches the code here. Unzip it and keep the folder somewhere. If you delete it, the extension stops working.
2. Open `chrome://extensions` (Edge: `edge://extensions`, Whale: `whale://extensions`).
3. Turn on Developer mode.
4. Click "Load unpacked" and choose the folder.
5. Open youplace.live. The Regionary panel appears on the right.

Click the Regionary icon in the toolbar to show or hide the panel.

To update, download the new version the same way, then remove the old one in `chrome://extensions` and load the new folder. You can see what changed in [CHANGELOG.md](CHANGELOG.md).


## About this project

This extension was made with AI assistance (vibe coding). I tested it on real guides and on griefed areas, and I checked the results myself.

Contact: Discord `dhsmf`

## License

The code is under the MIT License. See [LICENSE](LICENSE).

The name "Regionary" (리저너리), the icons and the panel background artwork are not covered by the MIT License. All rights reserved. If you make your own version from this code, please use a different name, icon and artwork.

---

## 한국어

YouPlace에서 그리핑된 그림을 고치는 걸 도와주는 크롬 확장이에요.

**캔버스에 칠하지 않아요.** 칠할 곳을 보여줄 뿐이고, 픽셀은 전부 직접 칠해야 해요.

**이 저장소의 [Releases](../../releases)에서만 받으세요.** 다른 곳에서 받은 파일은 여기 코드와 다를 수 있어요.

### 하는 일

**띄운 도안과 비교** (도안이 있는 그림)
사이트에서 평소처럼 도안을 띄우고 위치를 지정한 뒤, 리저너리에서 "띄운 도안 불러오기"를 눌러요. 도안과 캔버스를 칸마다 비교해서 다른 칸을 보여줘요. 다른 그림에 덮인 자리처럼 그냥 둘 칸은 붓으로 뺄 수 있어요.

**직접 고르기** (도안이 없는 그림)
지도에서 망가진 구역을 고르고 그리핑 선을 눌러 색을 집으면, 그 선을 주변 칸으로 메워요. 메우는 방식은 세 가지예요.

- 베끼기 (기본): 둘레 무늬가 가장 비슷한 근처 칸의 색을 가져와요. 디더링을 포함해 대부분의 그림에서 가장 자연스러워요.
- 섞기: 둘레 색을 평균 내요. 매끈한 그림의 가는 선에 좋아요.
- 다수결: 둘레에서 가장 많은 색으로 채워요. 셀 채색이나 작은 도트 그림에 좋아요.

두 방식 모두 결과가 지도 위에 겹쳐 보여요. 사이트에서 제자리에 불러오는 `.you` 도안이나 PNG로 저장할 수 있어요.

<img alt="리저너리 사용법" src="https://github.com/user-attachments/assets/765c32f2-6d0e-4ae7-a9cc-c06dcf613cbf" />

### 언어

패널은 한국어와 영어로 볼 수 있어요. 처음엔 브라우저 언어를 따라서, 한국어 브라우저면 한국어, 그 밖이면 영어로 떠요. 패널의 "지도 연결됨" 옆 **KO / EN**으로 바꿀 수 있고, 고른 언어를 기억해요.

### 하지 않는 일

- 픽셀을 찍거나 캔버스를 클릭하지 않아요.
- AI나 머신러닝을 쓰지 않아요. 캔버스에 있는 칸을 복사하거나 평균 내고, 아니면 도안과 비교할 뿐이에요.
- 저장된 도안을 바꾸지 않아요. 자기 브라우저에서 읽기만 해요.
- 내 정보를 어디에도 보내지 않아요.

### 얼마나 정확한가요

실제 도안에 가짜 그리핑 선을 그어 놓고, 메운 칸이 원본과 얼마나 가까운지 재 봤어요.

<img alt="메우기 시험 결과" src="https://github.com/user-attachments/assets/25779c72-5610-4fe7-a8ed-6e5e7b172817" />

### 자주 묻는 질문

<img alt="리저너리 자주 묻는 질문" src="https://github.com/user-attachments/assets/7386cdf6-718e-43f6-abbb-4aac428ebe02" />

### 네트워크와 저장

- 캔버스 타일을 `backend.youplace.live`에서 받아요. 사이트가 받는 것과 같은 공개 타일이에요. 버튼을 누르거나 구역 크기를 바꿀 때만 받고, 30초 동안 다시 써요.
- 글꼴을 Google Fonts에서 받아요.
- 사이트가 브라우저에 저장한 도안(IndexedDB `YouPlaceGuides`)을 읽어요. 읽기만 해요.
- 패널을 닫아 뒀는지와 고른 언어, 이 두 가지만 브라우저에 저장해요.
- 따로 요구하는 브라우저 권한이 없어요. `youplace.live`에서만 돌아가요.

### 설치

1. [Releases](../../releases/latest)에서 최신 버전의 **Source code (zip)** 을 받아요. 이 파일은 GitHub가 이 저장소에서 직접 만들어서 여기 코드와 항상 같아요. 압축을 풀고, 폴더를 계속 둘 곳에 둬요. 지우면 확장도 꺼져요.
2. 주소창에 `chrome://extensions`를 입력해요. (엣지는 `edge://extensions`, 웨일은 `whale://extensions`)
3. 오른쪽 위 "개발자 모드"를 켜요.
4. "압축해제된 확장 프로그램을 로드합니다"를 눌러 그 폴더를 골라요.
5. youplace.live를 열면 오른쪽에 리저너리 창이 떠요.

툴바의 리저너리 아이콘으로 창을 켜고 끌 수 있어요. 자세한 사용법은 위의 사용법 그림에 있어요.

업데이트할 때는 새 버전을 같은 방법으로 받은 뒤, `chrome://extensions`에서 옛 버전을 삭제하고 새 폴더를 로드해요. 바뀐 점은 [CHANGELOG.md](CHANGELOG.md)에 있어요.

### 이 프로젝트에 대해

AI의 도움을 받아 만들었어요(바이브 코딩). 실제 도안과 그리핑된 곳에서 시험하고, 결과는 제가 직접 확인했어요.

연락: Discord `dhsmf`

### 라이선스

코드는 MIT 라이선스예요. [LICENSE](LICENSE)를 보세요.

"리저너리"(Regionary)라는 이름, 아이콘, 패널 배경 그림은 MIT 라이선스에 포함되지 않고, 모든 권리는 만든 사람에게 있어요. 이 코드로 자기 버전을 만든다면 다른 이름, 아이콘, 그림을 써 주세요.
