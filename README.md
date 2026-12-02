# SG 브랜드 핵심 현황판 (PWA)

폰 홈 화면에 추가해 앱처럼 쓰는 브랜드 현황판입니다. 화면은 전부 `data.json` 하나에서 그려집니다.

## 파일

| 파일 | 역할 |
| --- | --- |
| `index.html` | 화면·스타일·동작 전체 (단일 파일, 외부 의존은 Pretendard 폰트 CDN뿐) |
| `data.json` | 브랜드별 현황 데이터. **비서진이 고치는 파일** |
| `manifest.json` | 앱 이름·아이콘·standalone 설정 |
| `sw.js` | 오프라인 캐시 (화면은 캐시 우선, `data.json`은 네트워크 우선) |
| `icon-192.png` / `icon-512.png` / `icon-maskable-512.png` | 홈 화면 아이콘 |
| `robots.txt` | 검색 노출 차단 |

## data.json 구조

```json
{
  "meta":   { "title", "updatedAt", "updatedBy", "updatedNote", "howToUpdate", "sources" },
  "personal": [ { "label", "date", "time", "where" } ],
  "brands": [
    {
      "id": "pochua",
      "name": "포츄아",
      "sub": "한 줄 설명",
      "status": "urgent | active | waiting",
      "statusText": "카드에 보이는 한 줄 핵심 상태",
      "next": { "label": "다음 일정", "date": "YYYY-MM-DD", "time": "HH:MM" },
      "owner": ["제리", "아이카"],
      "sourceBy": "Aside",          // 원본을 마지막으로 갱신한 비서/실행AI
      "sourceAt": "2026-12-02",     // 그 시점
      "updatedBy": "세이카",         // 이 카드를 data.json에서 고친 사람
      "updatedAt": "2026-12-03T00:45:00+09:00",
      "ask":    ["대표님 확인·결재 필요 사항"],
      "items":  [ { "t": "할 일", "due": "YYYY-MM-DD", "time": "HH:MM", "done": false } ],
      "history":[ { "d": "YYYY-MM-DD", "by": "누가", "t": "무슨 일" } ],
      "links":  [ { "label": "링크 이름", "url": "https://..." } ]
    }
  ]
}
```

- `status`: `urgent`(긴급), `active`(진행중), `waiting`(대기·보류). 정렬은 긴급 → 진행중 → 대기, 같은 상태면 `next.date` 빠른 순.
- `ask`가 하나라도 있으면 카드에 빨간 "확인 N" 박스가 뜨고, 펼치면 전문이 보입니다.
- `items[].done: true`는 취소선으로 표시됩니다.
- D-day는 기기 시간이 아니라 **한국 시간(KST)** 기준으로 계산합니다.

## 비서진 업데이트 방법

1. `data.json`에서 해당 브랜드 항목만 고친다.
2. `updatedBy`에 자기 이름, `updatedAt`에 지금 시각(예: `2026-12-03T09:10:00+09:00`)을 적는다.
3. 상태·일정·확인 필요 사항은 **확인된 사실만** 적는다. 추측·미확인 수치는 넣지 않는다.
4. 배포된 사이트라면 같은 파일을 저장소에 올리면 다음 접속부터 반영된다. (앱은 `data.json`을 네트워크에서 먼저 읽는다.)

## 배포 (라이브)

- 주소: <https://kylee2329-cpu.github.io/brand-dashboard/>
- 저장소: <https://github.com/kylee2329-cpu/brand-dashboard>
- GitHub Pages 소스는 **`gh-pages` 브랜치 (root)** 입니다. 그래서 `data.json`을 고친 뒤에는
  `main`과 `gh-pages` **두 브랜치에 모두** 올려야 사이트에 반영됩니다.

```
git push origin main && git push origin main:gh-pages
```

- 폰 브라우저에서 주소를 연 뒤 메뉴 → **홈 화면에 추가**. 앱은 `data.json`을 네트워크에서 먼저 읽으므로,
  갱신 후에는 화면의 새로고침 버튼을 한 번 누르면 바로 최신 내용이 보입니다.

> ⚠️ 웹에 올리면 주소를 아는 사람은 볼 수 있습니다. `robots.txt`와 `noindex`로 검색 노출은 막아 두었지만, 공개 저장소에 올릴 경우 금액·고객 정보·개인 이름은 `data.json`에 넣지 마세요. (현재 데이터에는 금액과 고객 식별 정보를 빼 두었습니다.)
