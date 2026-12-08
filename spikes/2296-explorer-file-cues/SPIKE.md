# 탐색기 파일 구분 시안 (#2296)

폴더와 파일을 빠르게 구분할 수 있는가? 같은 이름의 문서와 녹음, 깊게 중첩된 파일의 소속, 현재 연 문서를 탐색기에서 얼마나 쉽게 찾을 수 있는가?

| 화면 | 표시 |
| --- | --- |
| 지금 | 폴더는 화살표, 파일은 기존 문서·그림·HTML·일반 아이콘 |
| A | 열림·닫힘 폴더와 유형별 파일에 단색 아이콘을 쓰고 들여쓰기에 안내선을 추가 |
| B | A의 파일 아이콘에만 유형별 색을 추가 |
| C | A에서 폴더 이름과 확장자 앞의 파일 이름은 기본 글자색으로, 확장자는 보조 글자색으로 표시 |

## 아이콘

| 종류 | Lucide | B의 색 |
| --- | --- | --- |
| 폴더 | `Folder` / `FolderOpen` | 중립 |
| 리치오 문서 | `NotebookText` | 자주 |
| PDF | `FileType` | 빨강 |
| 워드 | `FileText` | 파랑 |
| 엑셀·스프레드시트 | `FileSpreadsheet` | 초록 |
| 파워포인트 | `FileChartColumn` | 주황 |
| 소리 | `FileAudio` | 보라 |
| 그림 | `Image` | 청록 |
| HTML·코드 | `FileCode` | 남색 |
| 압축 | `FileArchive` | 황갈색 |
| 그 밖 (`.txt` 포함) | `File` | 중립 |

## 기존 표면과 시안의 차이

- 기존 탐색기 트리 행, 화살표, 선택·hover·focus, ContextMenu·DropdownMenu를 사용한다. 줄 높이·글자 크기, 12px 들여쓰기와 5단계 상한, Host의 폴더 우선·이름 자연 정렬을 유지한다.
- Layout Rules의 한 칸짜리 선행 아이콘 대신 모든 시안에서 16px 아이콘 칸을 하나 추가했다. 폴더의 화살표와 아이콘을 각각 두고 파일 행의 첫 칸을 비워 같은 깊이의 이름 시작점을 맞췄다. 긴 이름은 기존 한 줄 말줄임을 사용한다.
- 안내선은 `--id-color-border`로 칠한 1px 선이다. B의 유형별 아이콘 색은 단일 중립 팔레트의 예외다. 기본 Plum의 탐색기 바탕·hover·선택·선택 hover 토큰과 비교한 B의 최소 아이콘 대비는 라이트 4.27:1, 다크 4.88:1이다.
- Shell 계약에는 `.txt`에 별도 텍스트 아이콘과 설명을 쓴다는 서술이 있다. 현재 목록에서는 Host가 `.txt`를 열 수 있는 문서로 분류하고 기본 화면은 `.md`와 같은 아이콘을 표시한다. 지금 화면은 코드를 따랐고 세 시안은 `.txt`에 일반 아이콘을 표시한다. 열기 동작은 기존 계약을 따른다.

## 실행과 캡처

개발 서버에서 `?explorer-cues=none|a|b|c` 중 하나를 붙여 페이지를 연다. 기본값은 `none`이다. 아래 명령은 저장소 루트에서 실행한다.

```powershell
pnpm install --frozen-lockfile
$sample = Join-Path $PWD 'tmp/자료 모음'
$files = @(
  '기록/지난 자료/원본/원본 사진.jpg', '기록/지난 자료/일정.md',
  '기록/초안.md', '안내/안내.md', '안내.md', '회의록.md', '회의록.m4a',
  '요약.pdf', '양식.docx', '정산.xlsx', '발표.pptx', '낭독.mp3',
  '사진.png', '미리보기.html', '데이터.json', '설정.ts', '묶음.zip', '메모.txt',
  '자료 정리 순서와 다음에 다시 확인할 항목을 적어 둔 긴 파일 이름.md'
)
foreach ($file in $files) {
  $target = Join-Path $sample $file
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
  $source = if ($file -eq '회의록.md') {
    "# 회의록`n`n## 논의한 내용`n`n- 다음 모임 날짜를 정합니다.`n- 지난 모임의 사진과 메모를 정리합니다.`n"
  } elseif ($file.EndsWith('.md')) { "# 참고 자료`n" } else { '' }
  [IO.File]::WriteAllText($target, $source)
}
pnpm browser:test explorer-file-cues
```

위 실행은 공용 persistent 브라우저에서 1440×900, 한국어, 같은 펼침·스크롤 상태로 전체 창과 탐색기를 각각 촬영한다. `captures/*-explorer.png`을 다음 명령으로 2배 확대한다. Python에 Pillow가 필요하다.

```powershell
@'
from pathlib import Path
from PIL import Image

for path in Path("spikes/2296-explorer-file-cues/captures").glob("*-explorer.png"):
    with Image.open(path) as panel:
        enlarged = panel.resize((panel.width * 2, panel.height * 2), Image.Resampling.NEAREST)
    enlarged.save(path)
'@ | python -
```

캡처에는 합성 파일 이름만 사용했다. 경로의 상위 항목과 절대 경로 툴팁은 캡처 단계에서 제거했다. 첨부 확장자 파일은 이름 비교를 위한 빈 파일이며, 파일 미리보기나 설치형 Desktop은 검증 범위 밖이다. 자동 검증은 `pnpm typecheck`만 실행하고 브라우저 시나리오는 시안 촬영에 사용한다.

## 변경 파일

- `apps/editor/src/shell/FolderTree.tsx`에 개발용 시안 전환, 아이콘 선택과 확장자 표시.
- `apps/editor/src/styles.css`에 시안의 열, 안내선, 텍스트와 아이콘 색 적용.
- `apps/editor/src/styles/tokens.css`에 B의 테마별 팔레트.
- `apps/editor/test/explorer-file-cues.browser.js`에 캡처 시나리오.
- `spikes/2296-explorer-file-cues/`에 이 기록과 전체 창 8장, 탐색기 2배 확대 8장.
