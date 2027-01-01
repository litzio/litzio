# UI 결정표와 실행 예제

| 상황 | 표면 | 사용할 구현 | 동작 | 대표 사용처 | 예외 |
| --- | --- | --- | --- | --- | --- |
| 문서 글자 수를 확인한다 (#2041) | 명령 센터 → 결과 대화상자 | CommandCenter·Lucide CaseSensitive·공용 Dialog | **글자 수**를 실행하면 공백 포함·제외 값을 표시하고 닫을 때 결과를 버림 | [문서 글자 수](editor-ux-shell-v1.md#문서-글자-수-2041) | 요청할 때 집계 |
| 키보드로 비서 대화를 전환한다 (#2345) | 문서·명령 찾기, 대화만 보는 모드 | CommandCenter·공용 Dialog·기존 결과 행과 선택 면·기록 행의 Status와 근황·Lucide ArrowLeftRight | 단축키나 **비서 전환** 명령으로 열고 이름·방향키·Enter로 선택. 일반 검색에도 대화 묶음 제공 | [Command center](editor-ux-shell-v1.md#command-center-363) | 대화 전용 모드의 목록은 보관하지 않은 대화 전체를 스크롤로 제공 |
| 열린 문서 안에서 글자를 찾는다 (#1982) | 문서 스크롤 영역(문서 탭·플러그인 문서 보기) 오른쪽 위에 뜨는 막대 | prosemirror-search decoration·Input(compact)·ghost icon-sm Button(aria-pressed 대소문자)·Lucide CaseSensitive/ChevronUp/ChevronDown/X·title 툴팁·`--shadow-overlay` | Ctrl/Cmd+F·명령 센터로 열기, 입력하는 대로 일치 표시와 `현재 / 전체`, Enter·F3 이동과 순환, Esc는 마지막 일치 자리로 caret·focus 복귀 | [문서에서 찾기](editor-ux-shell-v1.md#find-in-document-1982) | 입력 이름은 명령 센터처럼 placeholder와 접근성 이름(좁은 막대에 상시 이름표 없음). 일치 색은 경고 토큰 |
| 열린 문서에서 찾은 글자를 바꾼다 (#2039) | 편집 가능한 문서의 같은 찾기 막대에 두 번째 행 | Input(compact)·ghost icon-sm Button(aria-expanded)·outline sm Button·막대 안 상태 문구 | Ctrl/Cmd+H 또는 막대의 토글로 열기, 현재 항목 또는 모두 바꾸기, 바꾼 개수 표시 | [문서에서 찾기](editor-ux-shell-v1.md#find-in-document-1982) | 기존 찾기와 같은 접근성 이름·placeholder 규칙 및 위치를 사용해 본문을 밀지 않는다. |
| 문서에 단어별 강조 세트를 켠다 (#2020) | 문서 탭 줄의 형광펜 버튼과 메뉴, 설정의 "강조 세트" 분류 | ghost Button(켜지면 sm·색 점·세트 이름)·Tooltip·DropdownMenu(menuitemradio·menuitemcheckbox)·명령 센터 항목·ColorSwatches(강조색과 같은 radio 묶음)·Popover·Input·DangerConfirmation, 단어 표시는 ProseMirror inline decoration | 세트 고르기·끄기·폴더 기본값 따르기·이 폴더의 기본·세트 관리…, 문서별 선택이 폴더 기본보다 우선, 설정에서 세트·단어·색 정리. 편집에서 선택 도구 막대 "강조"(Popover의 색 radio·빼기), 강조된 단어 우클릭·Shift+F10은 본문 블록 메뉴(CommandMenu) 맨 위 강조 묶음(색 바꾸기는 두 번째 메뉴) | [강조 세트](editor-ux-shell-v1.md#highlight-sets-2020) | 같은 Host에서 공유하는 보기 설정. 저장은 Host·CLI 공용 작업. 설정에서 outline Button으로 파일 picker·기본 제공 세트 DropdownMenu를 열고, 세트 행의 ghost Button으로 JSON을 내보낸다. 팔레트 8색은 링크 파랑·기본 선택 자주와 구별되는 자기 값 |
| 링크로 이 문서의 블록을 연결한다 (#1956) | 기존 선택 영역의 링크 창 | Button·Input·FieldError·참조 삽입의 CommandMenu 행 | 문서 안 대상 고르기 → 검색·선택 → URL 갱신 → 적용 | [일반 링크](editor-ux-shell-v1.md#open-ordinary-links-725) | 후보는 링크 창 안에서 스크롤하며, 주소 입력과 검색을 각각 유지 |
| 비서 대화나 플러그인 작업 내용이 비어 있다 (#1898) | 기존 비서 패널·플러그인 작업 탭 본문 | EmptyState / ui.EmptyState | 주변 바탕 위에 제목·설명·필요한 다음 행동 하나를 가운데 정렬 | UI gallery → Screen parts, [P06](ui-patterns-v1.md#p06-빈-상태와-작성-시작) | 문서 내 빈 작성 자리는 해당 편집 부품이 소유 |
| 공개 GitHub 주소에서 플러그인을 추가한다 (#1750, #2190) | 플러그인 사이드바의 [더 보기] 메뉴 → [GitHub에서 추가…] → Dialog | outline sm Button·Dialog·Input·native checkbox·ChoiceGroup(릴리스/브랜치)·FieldError·Tooltip·Status plain·PluginApplySteps | 주소 입력 → [찾기] → 미설치 플러그인 여러 개 선택 → 따라갈 대상 → [추가]. 공통 추적을 지원하지 않는 선택 행에 사용할 추적을 표시한다. 추가 뒤 상세 이름 옆에 `GitHub <저장소/폴더> · 릴리스|브랜치`, 로컬은 `로컬 폴더` | [플러그인 설정 패턴](ui-patterns-v1.md#플러그인-설정) | 새 부품·토큰 없음. 폴더 선택 창은 단일 선택 listbox 계약(#1676)이라 주소 입력을 섞지 않고 같은 메뉴에서 별도 Dialog를 연다. 따라갈 대상 설명은 Tooltip |
| 공식 배포처에서 플러그인을 찾아 적용한다 (#2194, #2943) | 작업 막대 → 플러그인 → 사이드바 공식 배포처 묶음과 상세 탭 | PanelHeader·ContextMenu·Popover·Input·ghost Button·Status plain·EmptyState·Dialog(그림 확대)·PluginApplySteps | 이름·설명·확장자·소개 검색, 방향키 선택, 상세에서 설치·출처 전환의 신뢰 확인과 시작 안내, 업데이트·복구 | [플러그인 설정](editor-ux-shell-v1.md#plugin-settings-2125) | 목록에는 설명 한 줄을 표시한다. 확인은 본문을 밀지 않는 Popover로 연다. |
| 조직의 배포처에서 플러그인을 찾아 적용하거나 올린다 (#2124, #3006) | 작업 막대 → 플러그인 → [더 보기] → 배포처 관리 | ScreenFrame·Settings의 SelectControl·SectionCard·Row·Status plain·Tooltip·DropdownMenu·Input·outline Button·FolderDialog(선택 전용)·EmptyState·공용 Dialog·플러그인 적용 단계 | 주소 입력 또는 [선택…]의 FolderDialog 선택 전용으로 채우기 → 추가 → 배포처 선택 → 걸러내기 → 설치 또는 출처 전환의 신뢰 확인, 같은 출처의 업데이트. 쓰기 가능한 폴더에서 게시할 항목 선택 또는 맞추기, 더 보기에서 공식 판 가져오기와 배포 제거 | [플러그인 설정](editor-ux-shell-v1.md#plugin-settings-2125) | 배포처 선택 상자 옆 `settings-actions`에 추가·새로고침은 outline sm Button, 제거는 destructive sm Button을 쓴다. 제거 확인은 DangerConfirmation을 쓴다. |
| 플러그인 하나의 업데이트를 확인·적용한다 (#1750) | 상세와 목록의 우클릭 메뉴 | DropdownMenu·ContextMenu·sm Button·Status plain·Info Tooltip | 그 등록만 확인, 결과(최신·새 버전/새 내용·확인 오류)를 상세에 보이고 새 내용이면 [업데이트] | [플러그인 설정 패턴](ui-patterns-v1.md#플러그인-설정) | 새 부품·토큰 없음. 목록 머리에서 전체 확인 |
| 플러그인의 출처 업데이트를 확인·적용한다 (#1750, #2581) | 알림 센터와 설치 목록 머리·행·상세 | NotificationSource·outline sm Button(업데이트 확인·업데이트)·Status plain·Info Tooltip | 자동 확인 후 설치 가능한 항목을 조용히 한 건으로 알리고 [플러그인 관리]로 이동. 머리에서 전체 확인, 설치됨 옆에서 [모두 업데이트], 행에서 새 버전과 진행 상태, 상세에서 업데이트와 실패 사유를 표시 | [플러그인 설정 패턴](ui-patterns-v1.md#플러그인-설정) | 새 부품·토큰 없음. 열기와 함께 있을 때 업데이트는 보조 버튼 |
| GitHub 플러그인 적용 단계를 본다 (#2099) | 추가 대화 상자·플러그인 상세의 동작 줄 | Row·기존 자세히 보기 Tooltip·Lucide 상태 아이콘 | 현재 단계 이름과 받은 용량 또는 경과 시간, 실패 단계와 사유 | [플러그인 설정 패턴](ui-patterns-v1.md#플러그인-설정) | 단계의 순서를 표현하는 한 줄만 플러그인 화면에서 정의하고 기존 토큰을 사용한다. |
| 설치본이 바뀐 플러그인을 복구한다 (#1909) | 설치 목록 행과 상세 | ghost Button·Switch·outline sm Button·Status plain·Info Tooltip | 출처와 오류 상태를 표시하고 [다시 설치]로 해당 등록의 reload를 요청. 스위치·행 동작의 실패는 상세에 표시. 목록 전체의 오류는 알림 센터 | [플러그인 설정 패턴](ui-patterns-v1.md#플러그인-설정) | 기존 부품과 간격 토큰 사용 |
| Ollama를 셋째 AI 공급자로 고르고 진단한다 (#1917) | 비서 설정의 AI 공급자 줄과 공급자 진단, 입력 상자의 모델 메뉴 | 기존 공급자 줄(Row·ghost Button·Status plain·Tooltip), 진단의 Row(fact)·Input·FieldError·Status·기존 CLI 줄 부품 | 공급자 줄 셋(기본이 아니면 ‘다른 AI 연결’ 안), 사용 불가 이유는 상태의 hover·keyboard focus 안내, 진단에 주소·연결과 모델 수·실행 방식·Copilot CLI | [Ollama](main-agent-v1.md#ollama) | 새 부품·토큰 없음. 주소 칸은 그 공급자의 설정이라 공급자 줄 가까이의 Ollama 진단에 둔다 |
| 비서 공급자 CLI의 새 버전을 확인하고 업데이트한다 (#1904, #3015) | 비서 설정의 공급자 줄(이름 아래 버전, [진단] 앞 [업데이트])과 공급자 진단의 기존 CLI 줄과 그 아래 | Status plain·outline sm Button(업데이트)·Tooltip·알림 센터·native details/pre | 설치 버전 옆에 최신·업데이트 있음·확인하지 못함, 진행 중 ‘업데이트 중…’과 출력, 알림 센터의 결과와 접힌 출력, 업데이트할 수 없거나 이미 최신이면 비활성+이유 Tooltip. 공급자 줄은 새 버전이 있을 때만 단추를 두고 실패는 상태 자리에 ‘업데이트하지 못함’으로 보임 | [비서 CLI 업데이트](main-agent-v1.md#cli-새-버전과-업데이트) | 새 부품 없음. 출력 높이 토큰 하나 추가. 플러그인 업데이트 줄의 Status·버튼 관례, 확인하지 못함은 중립 |
| 비서 설정에서 Codex·Copilot CLI를 설치하고 로그인한다 (#2415, #2714, #2763, #2938) | 비서 설정의 Codex·Copilot·Ollama 진단, 기존 CLI 줄과 그 아래. 공급자 목록 Codex·GitHub Copilot 줄의 [진단] 앞(첫 단계·진행만) | outline sm Button(설치·로그인·장치 코드로 로그인·터미널에서 로그인·주소 열기·다시 확인)·plain Status progress(로그인 대기)·ghost sm Button(취소)·Row fact(장치 코드·직접 설치)·CopyButton icon-sm·Tooltip·알림 센터·native details/pre | 미설치 [설치], 로그인 필요 [로그인], 정상 [업데이트]. Copilot은 터미널 대안을 늘 보이고, Codex는 [장치 코드로 로그인]을 옆에 두며 터미널 대안은 실패한 뒤 보임. 진행 중 단추가 ‘설치 중…’, 로그인은 plain Status(‘장치 코드 입력 대기 중’ 또는 Codex ‘브라우저 로그인 대기 중’+[주소 열기])+[취소] 한 묶음. 끝난 뒤 다시 확인하는 동안은 단추 없이 plain Status progress(‘확인 중…’·‘로그인 확인 중…’, Copilot CLI의 첫 실행이 길어지면 ‘Copilot 처음 실행 준비 중… 몇 분 걸릴 수 있습니다.’), 응답 지연은 [다시 확인] | [CLI 설치와 로그인](main-agent-v1.md#cli-설치와-로그인) | 새 부품·토큰 없음. 업데이트 단추 자리를 상태별로 바꾸며, 로그인 주소가 나오면 한 번 열고 실패 옆에 터미널 대안을 표시 |
| 비서의 첫 AI를 고르고 평소 설정에서 다른 AI를 접어 둔다 (#2724) | 비서 설정의 AI 공급자 묶음, 입력 상자의 모델 메뉴 | Row(이름·설명)·outline sm Button(선택)·고른 줄 아래 AssistantProviderSetup(첫 단계만 채운 Button)·접는 ghost Button(aria-expanded)·Status plain·모델 메뉴의 공급자 묶음 안내 | 기본이 없으면 질문과 Copilot·Codex·Ollama 줄만, 고른 공급자 하나만 확인하고 준비되면 기본으로 자동 저장. 기본이 있으면 그 줄만 보이고 나머지는 ‘다른 AI 연결’로 접음 | [연결과 설정](main-agent-v1.md#연결과-설정) | 새 부품·토큰 없음. 펼치기만으로는 확인하지 않고, 확인하지 않은 공급자에는 상태를 표시하지 않음 |
| 문서 설정 (#1721) | 문서 위의 기존 접힘 구역 | SettingsRow·SettingsSelect·SettingsSwitch·Status·Button | 상태 표시·변경, 같은 높이의 두 열 속성 표, 선택지 안 참조 미리보기 | [문서 설정](editor-ux-shell-v1.md#document-settings-placement-554) | 기존 토큰으로 문서 전용 왼쪽 조작 축을 맞춤; 새 공통 부품·토큰 없음 |
| Host 폴더·파일·이미지 선택 (#1676) | 공통 모달 | FolderDialog·Dialog·Button·Input·Lucide·기존 토큰 | 한 번 클릭 선택, 두 번 클릭 이동/확정, 위치 기록·정렬·목록 키보드·선택 footer | [선택 창 계약](folder-picker-v1.md) | 단일 선택 listbox 유지. 이미지 미리보기는 오른쪽, 새 이름은 목록 안의 행. [즐겨찾기와 최근 폴더](folder-picker-v1.md#shared-places-2748)는 창이 직접 보인다 |
| 새 문서·다른 이름으로 저장·플러그인 새 파일·업무 흐름 산출물 경로의 위치와 이름 (#2098, #2662, #2728, #2730) | 공통 모달 | NewDialog·Dialog·Input·Button·FolderDialog의 목록 부분 | 폴더 목록이 처음부터 보이는 저장 창, 이름 칸 첫 포커스, 아래 위치 표시, 이름 충돌은 이름 칸에 표시 | [저장 창](folder-picker-v1.md#save-window-2728) | 즐겨찾기 등록 없이 Host 폴더를 고른다. 같은 폴더 고정인 다른 이름으로 저장은 작은 양식. 플러그인은 제목을 지정할 수 있다. |
| 다른 이름으로 저장 (#775) | 탭 컨텍스트 메뉴, Command Center, 위치·이름 모달 | ContextMenu·Tooltip·NewDialog | 원본 폴더와 다음 빈 사본 이름, 고정 확장자, 양식 안의 충돌 안내 | [탭 메뉴](editor-ux-shell-v1.md#save-as-775) | 문서와 플러그인 파일 사본은 각자의 파일 열기 경로로 새 탭에 연다. |
| 표의 행·열을 조작한다 (#1481) | 표 테두리의 현재 행·열 손잡이 | 기존 Button·Popover·CommandMenu·명시 대상 명령 | caret/도구 키보드 focus 때 표시, hover만은 숨김. 표시용 대상 강조는 선택이 아님 | [표 상호작용](table-interaction-v1.md) | 내용 크기 불변 |
| 짧은 속성 팝오버의 preview가 늦게 완성된다 (#1626) | 기존 대상 부착 metadata | MetadataProperties·Base UI·기존 compact Button/토큰 | 대상 가까운 동작 행에 Done, 반대쪽 intrinsic preview; 최대 크기로 방향 선택, 렌더만으로 flip하지 않음 | 그림·Mermaid·표·수식·절 label, [공통 계약](figure-authoring-v1.md#stable-metadata-actions-1626) | DOM/Tab은 시각 순서. 고정 preview 틀·pointerdown 제출 없음. 긴 원문은 기존 별도 폼 |
| Mermaid 원문 preview가 비동기로 완성된다 (#1625) | 기존 본문 폭 원문 폼 | PropertyForm·MermaidPreview·기존 토큰, native overflow/keyboard scroll | preview 높이를 예약해 표준 Apply 클릭과 뒤 caption 위치 유지 | [Mermaid Editor](figure-authoring-v1.md#mermaid-editor) | 작은 metadata 썸네일은 기존 intrinsic-ratio/no-letterbox 유지. 새 표면·클릭 우회 없음 |
| 플러그인 화면에 피드백을 표시한다 (#2206) | 창 알림 센터·컨트롤의 말풍선·기존 콘텐츠 자리 | ui.Notifications·ui.FieldError·ui.InPlaceStatus | 결과 및 백그라운드 작업은 알림, 입력 및 대화상자 오류는 연결된 Popover, 로딩 및 읽기 오류는 기존 자리 교체 | [피드백의 세 자리](plugin-screens-v1.md#피드백의-세-자리-2206) | 본체 구현과 토큰 재사용 |
| 플러그인별 현재 건수·상태를 표시한다 (#2647) | 작업 막대 아이콘과 더 보기 | ActivityBar·ghost Button·Tooltip·기존 Popover | 숫자 또는 상태 점, 접힌 항목은 최고 심각도 점으로 요약 |
| 플러그인 처리 코드에서 알림을 보낸다 (#2205) | 작업 막대의 공용 알림 센터 | NotificationSource·NotificationCenter·카드의 outline sm Button | 새 정보는 P07에 따라 5초 카드로 알림, 새 경고·오류는 자동 카드, 화면이 있으면 카드에서 열기 | [처리 코드 알림](plugin-screens-v1.md#처리-코드-알림으로-열기-2205) | 기존 알림 센터·토큰 사용 |
| 백그라운드 비서 대화에서 질문·승인 대기나 실패를 알린다 (#2340) | 작업 막대의 공용 알림 센터 | NotificationSource·NotificationCenter·카드의 outline sm Button | 대화 이름과 근황을 표시. 대기는 경고, 읽지 않은 실패는 오류. [대화 열기]는 [대화 전환 규칙](main-agent-v1.md#대화-탭-2349)을 따름 | [대화와 표시](main-agent-v1.md#대화와-표시) | 기존 알림 카드·토큰과 빠른 비서 전환 경로 재사용 |
| 플러그인 화면의 문서 보기에서 블록 안의 내용을 고친다 (#1976) | 기존 DocumentView 내부 스크롤 영역 | DocumentEditor 내용 편집(블록·문서 도구 숨김) + 공용 알림 센터 + 편집 상태 줄의 InPlaceStatus와 outline sm Button | 블록을 벗어날 때 저장, 막힌 동작은 문서를 바꾸지 않고 5초 경고 카드, 충돌은 고친 내용을 남기고 [다시 읽기(고친 내용 버림)] | [내용 편집](plugin-screens-v1.md#내용-편집) | 새 부품·토큰 없음. 막힌 동작 안내는 화면별 떠 있는 층 대신 공용 알림 센터를 쓰며, 정보 알림은 저절로 보이지 않아 경고로 둔다. 충돌은 편집 상태 줄, 저장·적용 실패는 알림 센터 |
| 플러그인 화면 안에서 저장본을 읽고 위치를 확인한다 (#1592) | 화면 소유의 내부 스크롤 영역 | ui.DocumentView + 기존 DocumentEditor readOnly/preview, paper·accent·InPlaceStatus | 같은 Host(열린 폴더와 무관), 명시 다시 읽기, revision이 같은 블록·개별 표 셀 이동/강조. 배치·폭 변화를 따라가되 사용자 스크롤 뒤에는 멈춤 | UI gallery → Document view; [화면 계약](plugin-screens-v1.md#문서-보기) | 새 editor/세션/검수 틀 없음. 폭·원문 배치는 플러그인 소유 |
| 플러그인 화면에서 경로 선택·기존 문서 열기 (#1592) | 기존 FolderDialog·일반 문서 탭 | FolderDialog의 일반 파일/PDF/폴더/.md 선택·기존 openFile·Button/Input | 고정 client·즐겨찾기 또는 Host 시작 위치에서 Host 허용 범위 탐색·명시한 문서와 저장 위치는 Host 범위·취소·미저장 보호, 생성 receipt와 opening 결과 구분 | UI gallery → Screen parts → Screen path selection; [화면 계약](plugin-screens-v1.md#파일폴더-선택과-문서-열기) | 새 색/대화/창 상태 API 없음. 폴더 열기와 선택 분리 |
| 파일에서 플러그인 화면을 연다 (#2018) | 탐색기 파일 메뉴·문서/PDF 탭 줄 파일 메뉴·후보 선택 모달 | ContextMenu·DropdownMenu·Dialog·Button·기존 아이콘 | 단일 클릭과 Enter/Space에 동일한 기본 열기 순서 적용. 복수 후보는 파일명과 실행 버튼으로 고르고 취소 시 행에 focus 복귀 | [탐색기와 탭의 파일 동작](editor-ux-shell-v1.md#plugin-file-actions-2018) | 직접 누른 메뉴 버튼이 없는 복수 후보 선택에 Dialog를 사용한다. |
| 탐색기에서 파일을 옮긴다 (#2201) | 탐색기 폴더 행·열린 폴더 머리·빈 공간 | 기존 문서 드래그의 포인트 색·공용 알림 센터 | 이동 가능 위치는 드래그 중에만 강조하며 행 크기를 유지한다. 결과는 알림 센터에서 확인한다. | [탐색기 파일 이동](editor-ux-shell-v1.md#explorer-file-move-2201) | — |
| 탐색기에서 문서·폴더를 만들거나 파일 이름을 바꾼다 (#2409) | 탐색기 트리 행 | 공용 compact Input·FieldError·기존 탐색기 아이콘과 행 토큰 | 만든 대상과 바꿀 파일의 자리에서 이름 입력·Enter 확정·Esc와 바깥 이동 취소 | [탐색기 이름 입력](editor-ux-shell-v1.md#explorer-name-input-2409) | 다음 행을 밀지 않도록 입력에 FieldError를 띄운다. |
| 탐색기에서 파일을 같은 폴더에 복제한다 (#2237) | 탐색기 파일 행의 ContextMenu | ContextMenu 항목의 Tooltip·사본 행의 Input·복제 실패 알림 | 복제는 이름 바꾸기·삭제 묶음 맨 앞에 두고, 저장본으로 만든다는 안내는 Tooltip으로만 보인다. 만든 사본에 focus를 두고 이름 바꾸기 입력을 연다. | [탐색기 복제](editor-ux-shell-v1.md#explorer-duplicate-2237) | 사용 가능한 메뉴 항목의 안내 Tooltip은 비활성 이유와 같은 부품을 쓰고 옆 항목을 가리지 않도록 오른쪽에 둔다. |
| 탐색기에서 지우는 중인 파일·폴더를 알아본다 (#2811) | 탐색기 행, 그 파일의 열린 탭 | 흐린 행·LoaderCircle·문서 상태 “삭제 중…”·삭제 실패 알림 | 확인 뒤 창을 막지 않고 행을 끝날 때까지 남긴다. 완료는 알리지 않고, 실패만 이름과 이유로 알린다. | [기다리지 않는 삭제](editor-ux-shell-v1.md#deleting-without-waiting-2811) | 행의 문구는 늘리지 않고 접근성 설명과 title로 준다. |
| 플러그인 코드 화면의 그래프·구간·요약 (#1592 2-3) | 기존 플러그인 작업 탭 | Chart(Recharts), Slider(Base UI), Toolbar, SummaryCard, ScreenLayout, 기존 Button/Input/Select(SelectControl)/DataTable(행 선택), DangerConfirmation(confirm) | 토큰 색·전체 폭 그래프·hover/키보드 값·단일/구간 선택 | UI gallery → Screen parts; [화면 계약](plugin-screens-v1.md#화면-부품) | 자체 화면 코드 허용, 디자인 강제 없음. 기존 부품이 없어 그래프·슬라이더 wrapper와 작은 배치 부품 추가 |
| 플러그인 화면에서 문서·작업처럼 열어 보는 항목을 줄 목록으로 보인다 (#1894) | 기존 플러그인 작업 탭 본문 | ui.ItemList: 줄마다 ghost Button, Status 표시·plain 글자, type-body·type-helper, 묶음 제목은 type-item-name과 ghost sm Button·Lucide chevron·aria-expanded | currentId로 현재 줄의 선택 배경·앞쪽 표시와 aria-current, 줄 전체 클릭·Enter로 열기, 위·아래·Home·End 이동, 묶음 접기와 접힌 항목 수, 세부 정보 위치별 열 정렬, 좁은 폭은 이름 아래로 | UI gallery → Screen parts → Item list; [화면 계약](plugin-screens-v1.md#공용-정보-부품) | 값을 비교하는 데이터는 DataTable. 새 토큰 없음. 정렬·필터·검색·여러 줄 선택·줄 안 조작·가상 스크롤은 제공하지 않는다 |
| 작업 탭의 머리를 한 줄로 줄여 본문을 위에서 시작한다 (#2016) | 기존 작업 탭 머리(TaskHeader), 배포처 관리·플러그인 화면과 업무 흐름 공통 | 구역 이름 역할 제목, 보조 크기·보조 글씨 색의 대상 정보(ScreenLayout `details`), ghost icon-sm Button·Lucide Info·Tooltip(설명), 기존 Status·Button | 한 줄에 돌아가기·제목·대상 정보·ⓘ·상태·동작, 위아래 `--space-3`, 긴 제목·대상 정보는 말줄임과 `title` 안내, 제목 쪽 폭이 문서 탭 이름 최대 폭보다 좁아질 때와 640px에서만 상태·동작이 아래 줄 | UI gallery → Screen parts → Return to list; [화면 계약](plugin-screens-v1.md#머리-구역과-작업-흐름) | 새 토큰 없음. 설정은 목록+상세 구조로 따로 그린다. 접기·더 보기 메뉴 없음 |
| 플러그인 화면에서 목록으로 돌아간다 (#1897) | 작업 탭 머리 줄의 맨 앞, 제목 앞 | ScreenLayout `back`: ghost icon-sm Button·Lucide ArrowLeft·보조 글씨 색·Tooltip(hover·keyboard focus) | 플러그인이 알릴 때만 표시, 화살표는 back이 없을 때의 제목 시작선, Tab 순서는 머리 조작의 처음, 돌아갈 곳 이름은 접근 가능한 이름과 안내로만, 비활성은 기존 모양, 누르면 플러그인의 onBack | UI gallery → Screen parts → Return to list; [화면 계약](plugin-screens-v1.md#머리-구역과-작업-흐름) | 새 토큰 없음. 경로 표시·화면 스택·이력·전용 단축키 없음 |
| 탐색기·작업 화면·설정에 진입한다 (#1817) | 창 왼쪽 끝의 작업 막대(72px) | ghost Button·Tooltip·Popover+Input(더 보기)·Lucide·PluginIcon 단색 | 탐색기·비서·플러그인 다음에 구분선과 업무 흐름이 온다. [플러그인]은 플러그인 사이드바를 연다. 가운데 보이는 항목끼리 끌어 순서 변경, 탭 줄 삽입선 재사용. 넘치면 ‘더 보기’ 검색 목록, 세로 toolbar 하나의 Tab 정지점과 화살표 이동 | [작업 막대](editor-ux-shell-v1.md#activity-bar-671--1817) | 위·가운데 항목은 20px 아이콘과 두 줄 이름으로 compact control보다 큰 64px 폭 항목; 막대 안 플러그인 그림은 한 가지 색 |
| 사용자 정보를 확인한다 (#2797) | 시작 화면 인사말 앞 원형 버튼과 아래 카드 | ghost Button·Tooltip·Popover·Row(fact)·ghost sm Button | 원에 이름·성 표시. 사람 모양 선택 시 이름과 원을 숨김. 버튼 이름은 사용자 정보. Desktop은 설정에서 보기 제공 | [사용자 버튼](editor-ux-shell-v1.md#user-button-2797) | 이 항목만 36px 원형. 짧은 사실 행은 좁은 창에서도 한 줄 유지 |
| 백그라운드 서비스 연결을 확인하고 다룬다 (#2869) | 작업 막대 맨 아래 서버 아이콘과 오른쪽 카드 | ghost icon-sm Button·Tooltip·Popover·Row(fact)·HostStatus·outline sm Button(다시 연결)·ghost sm Button | 연결됨·경고는 점, 연결 중은 빈 원, 끊김은 느낌표. 상태를 버튼 이름과 도움말에 포함. 브라우저는 실행 계정 표시. Desktop에서만 설명과 조작 제공. 다시 연결 실패 시 복구 대화상자 열기 | [서비스 버튼](editor-ux-shell-v1.md#background-service-2869) | 사용자 카드와 같은 사실 행 배치 |
| 창의 알림을 확인한다 (#1994) | 작업 막대 아래 묶음의 설정 바로 위 종·버튼 오른쪽 수동 popover, 경고·오류 자동 목록은 작업 막대 바로 오른쪽 창 아래 | compact ghost icon Button·outline sm Button·Tooltip·기존 Base UI Popover | 정보는 `signal` 파랑, 경고·오류는 종과 같은 색으로 개수 배지를 채우고 2px 컷아웃으로 종과 구분·종은 문서와 비겹침·더 보기로 접히지 않음·수동 목록은 종 오른쪽 overlay·새 플러그인 정보는 탭 줄 아래 창 중앙에 출처와 최신 문구(최대 두 줄)를 보여 주는 고정 폭 5초 카드 한 장으로 묶고 목록이 열리면 목록만 표시·자리 잡은 자동 카드는 머리줄·탭 줄 동작과 비겹침, 탐색기 임시 겹침, focus를 가져가지 않음·목록 Escape는 종 복귀 | [알림 배치](editor-layout-rules-v1.md#activity-bar-notifications-1994), [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터) | 소유자 승인 위치 변경. 문서 높이·최소 높이 불변, 비편집 history 경계는 shell 밖에 유지 |
| 문서나 플러그인 화면을 다른 창에서 작업한다 (#2221, #2374) | 문서·플러그인 탭의 컨텍스트 메뉴, 문서의 파일 작업 메뉴, 주 창 밖으로 탭 끌어 놓기 | ContextMenu·DropdownMenu·Lucide·탭과 알림 센터 | 새 창으로 옮기기·주 창으로 돌려보내기, 문서 닫기에는 기존 미저장 보호, 막힌 탭을 끌어 놓으면 메뉴의 사유를 알림 센터에 표시 | [탭 이동](editor-ux-shell-v1.md#move-a-document-to-another-window-2221) | 작업 막대가 없는 창에서는 탭 전체 화면의 알림 배치를 재사용 |
| 비서에게 무엇으로 답할지 고른다 (#3025) | 입력 상자 마지막 줄의 모델 단추 → 메뉴 | AssistantModelMenu: ghost sm Button·DropdownMenu·DropdownMenuRadioGroup(모델은 Check 목록, 추론 강도는 눈금 막대, 나머지는 view-toggle)·ProviderIcon·Tooltip | 공급자·모델·추론 강도·세션 모드를 한 메뉴에서 고르고 고른 뒤에도 열어 둠 | [대화와 표시](main-agent-v1.md#대화와-표시) | 쓰기 범위는 옆의 단추가 따로 연다 |
| 비서의 남은 사용량과 컨텍스트를 확인한다 (#1581, #3025) | 입력 상자 아래 사용량 줄 | AssistantUsageLine·Base UI Tooltip·기존 토큰 | 공급자가 준 비율을 늘 보이고 80%부터 경고색과 초기화 시각, 줄 전체의 hover·keyboard focus에 자세한 값 | [질문과 사용량](main-agent-v1.md#질문과-사용량) | 비율이 없는 공급자는 컨텍스트만 표시 |
| 답변을 만든 모델을 확인한다 (#3026) | 답변 아래 동작 줄의 복사 단추 옆 | 흐린 type-helper 글자·`title`의 전체 이름 | 끝난 답변에만 표시, 모르면 비움 | [대화와 표시](main-agent-v1.md#대화와-표시) | 누르는 요소가 아니다 |
| Desktop 새 버전을 설치한다 (#2810) | 제목 줄 오른쪽 묶음의 맨 앞 | 공용 sm Button(준비됨 default, 받지 못함 outline)·Lucide RefreshCw·Tooltip | 준비되면 설치할 때까지 유지하고 누르면 바로 업데이트를 시작. 받지 못했으면 설정의 업데이트를 열어 이유와 다시 받기를 표시. 응답을 기다리는 동안 누를 수 없음 | [업데이트 계약](desktop-distribution-v1.md#update-lifecycle-and-work-protection) | 내려받는 중에는 표시하지 않음. 알림 센터·설정 버튼에 중복 표시하지 않음 |
| 비서가 작업 중일 때 업데이트할지 확인한다 (#2810) | 창 또는 설정 위 모달 | 공용 Dialog·outline/default sm Button | [취소]에 먼저 초점, 취소하면 누른 버튼으로 복귀. 저장 확인보다 먼저 표시 | [업데이트 계약](desktop-distribution-v1.md#update-lifecycle-and-work-protection) | 지우는 것이 없고 대화가 남으므로 DangerConfirmation과 빨간 버튼을 쓰지 않음 |
| 업데이트 전에 미저장 탭을 모두 저장한다 (#770) | 창 또는 설정 위 모달 | 공용 Dialog·outline/default sm Button·FieldError·`type-body`/`type-helper` | 미저장 탭 이름 목록 → [모두 저장하고 업데이트] 또는 [취소]. 저장할 수 없는 탭의 이유는 이름 아래 표시 | [업데이트 전 저장](desktop-distribution-v1.md#save-before-updating-770) | 실패한 탭 이름에 오류를 띄우고 목록에 없으면 저장 단추에 띄운다. |

| Desktop 시작을 기다린다 (#2970) | 별도 부팅 창 | 격리한 Electron 창·브랜드 로고·공용 토큰·기본 button | 실제 단계와 경과 시간, 오래 걸리면 시작 취소. 동작 줄이기는 고정 점과 즉시 전환 | [시작 계약](desktop-distribution-v1.md#boot-window-2970) | Editor보다 먼저 표시하기 위해 시스템 글꼴과 전용 preload만 사용한다. 파일 탭은 기존 InPlaceStatus와 Status progress를 쓴다. |
| Desktop 창을 숨기거나 완전 종료한다 (#1448) | Windows 트레이 | Electron Tray/Menu + 기존 brand icon·native dialog | 열기·종료, 최초 백그라운드 안내·설정 보존, 종료 시 작업 중단 안내와 기존 미저장 보호 | [Desktop 트레이 계약](desktop-distribution-v1.md#close-to-tray-1448) | 소유자가 승인한 OS 표면으로 renderer 공통 부품 밖이다. 창은 같은 편집 세션을 유지하며 실제 native 시각·패키지 수락은 미확인 |
| Windows 탐색기에서 폴더를 바로 연다 (#2789) | Windows 탐색기의 폴더·폴더 안 빈 곳 우클릭 메뉴 | NSIS 현재 사용자 레지스트리 등록 + 기존 폴더 열기·탐색기 focus·공용 알림 센터 | 실행 중인 주 창을 앞으로 가져와 즐겨찾기 폴더로 열고 탭과 편집은 유지, 열지 못하면 폴더 창과 같은 이유 안내, 열린 모달의 focus 유지 | [탐색기에서 폴더 열기](desktop-distribution-v1.md#open-a-folder-from-file-explorer-2789) | 소유자가 승인한 OS 표면으로 renderer 공통 부품 밖이다. 파일 메뉴와 켜고 끄는 설정은 없다. |
| 비서 질문에 답하고 기록을 확인한다 (#1443) | 기존 대화 본문, 대기·전달 중에는 턴 하단 | AssistantQuestion + native fieldset/radio + 공용 Input/Button | 선택·직접 입력, 렌더 확인 뒤 수락. 전달된 비동기 답은 답 메시지 위치에, 그 밖의 기록은 물은 위치에 기존 카드로 표시 | [질문 계약](main-agent-v1.md#질문과-사용량) | 기존 대화·질문 소유권 유지. 공용 Host 질문은 Copilot 지원, native ACP 질문 확장은 미지원 |
| 내가 보낸 메시지로 이동한다 (#2536) | 대화록 왼쪽 여백의 세로 toolbar | 작업 막대와 같은 키보드 이동·ghost Button·오른쪽 Tooltip | 첫 줄과 묶음의 나머지 개수 미리 보기, 현재 구간 표시, 첫 메시지로 이동 | [대화와 표시](main-agent-v1.md#대화와-표시) | 글을 밀지 않고 여러 메시지의 위치를 나타내기 위해 눈금 단추 높이는 `--space-2`로 두고 여백이 부족하면 막대를 숨긴다. |
| 비서의 작업 과정과 새 내용을 읽는다 (#1436/#1440/#1492) | 기존 대화 패널 | native details/summary + outline sm Button + Lucide ArrowDown | 과정 기본 접힘·현재 단계 한 줄·답 아래 바뀐 파일([비서 대화의 층](ui-patterns-v1.md#비서-대화의-층)), 위로 읽을 때 위치 유지·새 내용 알림·명시적 하단 이동 | [읽기·진행 계약](main-agent-v1.md#대화와-표시) | 질문 기록 뒤에 이후 작업 단계와 답변을 이어 표시. 화면 내부 interaction이며 Host 상태·CLI 작업 추가 없음 |
| 비서 대화들의 작업·완료·답변 필요를 확인한다 (#1424, #2337, #2367) | 작업 막대 비서 항목(탭 전체화면에서는 제목 줄 비서 버튼)과 대화 기록 행 | 작업 막대 항목 아이콘 또는 ghost sm Button의 agent-dot·Tooltip, 기록 행의 plain Status, 항목·버튼은 text-muted/signal/warning 토큰의 8px 표시와 2px 컷아웃, 기록 행은 기존 text-muted/accent/warning/danger 토큰 | 빈 원은 작업 중, 채운 원은 완료(읽지 않음), 사각형은 확인·답변 필요(읽지 않은 실패 포함). 항목은 모든 대화 중 가장 급한 상태 하나이며, 패널이 열린 동안은 보고 있지 않은 대화만 보이고 기록 목록이 대화록을 덮으면 숨김. 상태는 늘 한 곳: 작업 막대가 보이는 동안 제목 줄 비서 버튼은 패널 여닫기만 하고, 작업 막대가 숨는 탭 전체화면에서만 버튼이 같은 표시를 붙임. 기록 행은 같은 모양과 오류 점·한 줄 근황. 대화록에서 본 완료·실패는 읽음 | [비서 상태](main-agent-v1.md#대화와-표시) | Host 목록의 activity와 기존 대화·제출 관측을 재사용하며 OS 알림·소리 없음 |
| 플러그인 설정에 진입한다 (#1334, #2943) | 플러그인 사이드바 → 설치됨 → 상세 탭 | PluginBrowser·ghost Button·Row·SettingsSwitch | 목록에서 이름을 선택하면 상세에 설정과 비밀값 입력란을 표시한다. 상세의 스위치는 플러그인을 켜고 끈다. | [플러그인 설정](editor-ux-shell-v1.md#plugin-settings-2125) | 없음 |
| 스크롤 위치를 표시·조작한다 (#1183/#1182, #2953) | 문서와 큰 스크롤 영역의 오른쪽 여백 | DocumentScroll과 PanelScroll이 공유하는 Scrollbar(Base UI ScrollArea), 표시 폭 6px·잡는 폭 8px, [border-strong과 scrollbar-hover](editor-visual-language-v1.md#tokens-and-palette) | 원래 요소의 scrollTop·키보드·선택·탭 순서 유지. 넘칠 때만 항상 표시하며 내용의 위치와 폭을 유지 | 문서·시작 화면, 탐색기·비서 명단·플러그인 목록, 개요·표·그림, 비서 대화, 설정 두 열, 작업 탭과 배포처 목록, 문서 보기, 폴더 선택 두 열, 시계열 보기·신호·묶음·그래프 | 가로 이동도 필요한 PDF·연결 자료·시계열 측정표와 코드·표·수식·입력칸·메뉴 등 작은 영역은 공통 CSS의 얇은 기본 막대에 쉴 때와 같은 색을 쓴다. 의도적으로 숨긴 탭 줄은 제외. [배치와 적용 범위](editor-layout-rules-v1.md#alignment-and-ownership). |
| 문서 내용을 읽고 편집한다 | 문서 본문 | 기존 Tiptap editor / NodeView와 Core operation | 직접 입력은 즉시 적용·Undo · 디스크는 Save · 미저장 닫기는 Save/Don't save/Cancel ([저장 계약](editing-session-save-v1.md#switching-and-recovery), [P04](ui-patterns-v1.md#p04-적용취소완료)) | [DocumentEditor](../../apps/editor/src/DocumentEditor.tsx) | 별도 editor engine을 만들지 않는다. [미적용 초안](editing-session-save-v1.md#applied-content-and-drafts)은 직접 본문 입력과 다르다. |
| 대상의 작은 속성을 고치며 본문 문맥을 유지한다 | 대상에 붙는 작은 편집면 | 기존 속성 폼과 Popover | Metadata는 객체 도구 줄의 속성으로 진입 · Done/유효한 바깥 pointer 적용·Esc 취소 · 오류는 초안 유지 ([P03](ui-patterns-v1.md#p03-편집-진입), [P04](ui-patterns-v1.md#p04-적용취소완료)) | [MetadataProperties](../../apps/editor/src/metadata-properties.tsx) | 바깥 적용은 클릭 위치 focus 유지. 링크·교차참조의 명시적 Apply/Cancel, [미주](footnotes-v1.md#editor), [인용 동결](../adr/0008-citations-and-bibliography.md)은 [P04](ui-patterns-v1.md#p04-적용취소완료)의 별도 경계다. |
| 독립 작업을 열어 다른 문서와 오간다 | 작업 탭 | 기존 탭 / ViewWorkspace / UnsavedChangesDialog | 업무 흐름·Plugin은 작업 막대·명령 센터로 진입 · 오류는 탭/알림에 표시 · 미저장 Plugin 탭은 [탭 닫기 확인](plugin-screens-v1.md#화면의-미저장-변경-2316)에서 화면이 등록한 함수를 저장에 사용 · 문서 보기의 [내용 편집](plugin-screens-v1.md#내용-편집)은 블록을 벗어날 때 저장 | [화면 코드](plugin-screens-v1.md), [업무 흐름 화면](workflows-v1.md#editor의-업무-흐름) | 문서 탭은 별도 [편집·복구 세션](editing-session-save-v1.md#editor-ownership)을 갖는다. 집계·작업 목록을 문서 본문처럼 꾸미지 않는다. |
| 문서를 편집하며 다른 대화에 들어간다 (#2344, #2351) | 작업 막대 비서 항목으로 여는 사이드바의 비서 명단 보기 | PanelHeader와 ghost icon-sm 새 대화 Button, 파일 행 선택 면, 기록 행의 Status·근황·DropdownMenu·ContextMenu·이름 변경 Dialog, 선택지 outline sm Button·Tooltip | 보관하지 않은 대화 전부를 기록과 같은 Host 순서의 묶음 없는 한 목록으로, 한 번 눌러 기존 비서 패널에 재개, 보기 안 스크롤. 선택지 2~4개인 질문 하나를 기다리는 행은 근황 아래 outline sm Button 선택지로 대화를 열지 않고 답함(#2346) | [Assistant roster](editor-ux-shell-v1.md#assistant-roster-2344--2351) | 좁은 창에서 행이 가려지는 실패는 알림 센터에 표시. 선택지 단추는 행을 여는 단추의 형제이며 설명은 Tooltip. |
| 문서 옆에서 대화를 이어 가거나 대화 둘을 나란히 본다 (#2349) | 편집 그룹의 대화 탭 | 기존 DocumentTabs·편집 그룹·닫은 탭 다시 열기, 탭 아이콘 자리의 plain Status·Lucide MessageSquare, 명단 행과 패널 ⋯의 DropdownMenuItem·DropdownMenuSeparator, 패널과 같은 대화 보기 | 명단 행·패널 ⋯의 ‘탭으로 열기’·‘옆에 열기’로 열고, 한 대화는 창에서 한 곳에만 보임. 탭이 있는 대화를 고르면 그 탭으로 감. 닫아도 작업은 계속되고 확인을 묻지 않음. 보내지 않은 글은 닫은 탭 다시 열기로 돌아옴(이미 열린 탭에는 입력창이 비어 있을 때만). 대화록·입력창은 문서 열 폭 토큰까지 | [대화 탭](editor-ux-shell-v1.md#assistant-conversation-tabs-2349) | 새 창으로 옮기기와 다시 열 때 복원은 없음. 패널 ⋯는 공급자 로그 전용에서 ‘더 많은 작업’으로 바뀌고 Desktop이 아닐 때 공급자 로그 항목만 비활성. |
| 문서를 보며 보조 작업을 동시에 한다 | 도킹 패널 | 기존 shell 패널 · 답변 동작은 CopyButton icon-sm + Tooltip | 사용자 오른쪽 말풍선·AI 왼쪽 본문, turn 끝 복사 1개 ([역할 구분](main-agent-v1.md#대화와-표시)) · Assistant로 진입 · Esc는 열린 선택 팝업부터 닫음 · 좁은 창 Escape/Close는 이전 편집 focus 복귀 ([비서 계약](main-agent-v1.md#대화와-표시)) | [AssistantPanel](../../apps/editor/src/shell/AssistantPanel.tsx) | 좁은 창의 modal 전환은 [현재 패널 계약](main-agent-v1.md#대화와-표시)을 따른다. 파일 참조는 대상 Host의 Explorer ContextMenu에서 초안 칩으로 추가하며(`@` 검색 제거, #1253), `/` 명령과 스킬은 입력 포커스를 유지하는 listbox에 ghost sm Button을 한 줄씩 놓고 아래 두 줄에 선택 설명을 표시한다. 스킬은 칩·경로 Tooltip을 사용한다([스킬 계약](main-agent-v1.md#현재-한계)). Button·Tooltip을 재사용한다([#1047 계약](main-agent-v1.md#대화와-표시)). 범용 Plugin 패널 API는 없다. |
| 현재 작업에서 확인이나 별도 입력 경계가 필요하다 | 모달 | Dialog / DangerConfirmation / 기존 파일 picker | 제목→대상→명시적 동작 · 안전한 취소·focus 복귀 · busy 중복 실행 방지 ([P12](ui-patterns-v1.md#p12-모달파일복구설정-범위)) | [FolderDialog](../../apps/editor/src/shell/FolderDialog.tsx) | 확인·파일 선택만으로 제한하는 새 규칙은 없다. 파일·복구에 metadata의 바깥 적용을 이식하지 않는다([P12](ui-patterns-v1.md#p12-모달파일복구설정-범위)). |
| 설치된 버전의 변경점을 읽는다 | 주 창의 읽기 전용 작업 탭 | DocumentScroll · Markdown 읽기와 제목 번호 열 · Button outline sm | 설정의 버전 줄에서 같은 탭을 열고 하단 단추로 해당 버전의 웹 탭을 연다 | [ChangesTab](../../apps/editor/src/shell/ChangesTab.tsx) | [변경 이력](editor-ux-shell-v1.md#installed-change-history-3096)은 앱에 포함된 본문이라 문서 세션이 없다. |
| 앱 전체 설정을 바꾼다 | 작업대 위 모달 | 공용 Dialog의 large 크기 · SettingsDialog | 앱 설정은 즉시 반영 · 문서 Save와 분리 · 선택값 저장 오류는 해당 컨트롤의 말풍선 · 강조 세트 가져오기 실패는 알림 센터 ([P12](ui-patterns-v1.md#p12-모달파일복구설정-범위), [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터)) | [SettingsDialog](../../apps/editor/src/shell/SettingsDialog.tsx) | [AI 설정의 순차 자동 저장](main-agent-v1.md#연결과-설정)의 저장 시점은 각 계약을 따른다. [#2410 모달 수명·키보드·캡처](editor-ux-shell-v1.md#settings-modal-2410)를 따른다. |
| 흐름을 실행하고 상태·승인 대기를 본다 (#2390) | 업무 흐름 작업 탭, 공용 알림 센터 | TaskHeader / ScreenLayout / Section / Row / Status / EmptyState / Dialog / FolderDialog / NotificationSource | 시작 값 입력, 실행 상세에서 목록으로 돌아가기, 승인 대기 카드에서 탭 열기 | [업무 흐름 화면](workflows-v1.md#editor의-업무-흐름) | 실행 목록의 Row는 여는 버튼과 실행 상태별 조작을 형제 컨트롤로 둔다. |
| 흐름을 만들고 고친다 (#2420) | 업무 흐름 탭의 흐름 편집 화면 | TaskHeader / ScreenLayout / Button / Input / SelectControl / DropdownMenu / Popover / FolderDialog / NewDialog / FieldError / DangerConfirmation | 목록에서 열기 → 세로 카드에서 조건·단계 편집 → 저장 후 목록으로 복귀 | [업무 흐름 화면](workflows-v1.md#editor의-업무-흐름) | 치환 값은 일반 텍스트 입력을 유지하고 초점이 없을 때 칩으로 표시한다. 여러 등록 오류는 필드 아래에 공간을 확보해 동시에 읽는다. |
| 흐름의 순서·값 연결과 마지막 결과를 읽는다 (#2421) | 흐름 편집 화면과 실행 상세의 본문 위쪽, 편집기 단계 카드 | 공용 ghost Button·Lucide chevron·`aria-expanded` / 단계 상태는 Status plain / 결과는 native details·summary와 카드 머리에 쓰는 Lucide chevron | 지도의 단계에서 카드로 이동, 값 칩과 지도 초점·hover에서 연결 강조, 단계별 결과에서 파일 열기 | [업무 흐름 화면](workflows-v1.md#editor의-업무-흐름) | 지도는 단계 순서를 보존하는 DOM 목록이며 줄바꿈한다. 좁은 폭에서는 머리로 접는다. |

- Status: Implemented
- Last verified: 2026-11-16 — #1662 문서·현재 코드·연결 계약을 정적으로 대조했다. 제품·브라우저 실행 재검증 없음.
- Scope: 에이전트의 기존 UI 선택과 소유자의 개발 갤러리 검토. [#1013 승인 범위](https://github.com/litzio/litzio/issues/1013#issuecomment-6594406926).
- Authority: [DESIGN.md](../../DESIGN.md), [AGENTS.md](../../AGENTS.md), [Visual Language](editor-visual-language-v1.md), [Layout Rules](editor-layout-rules-v1.md), [UI Patterns](ui-patterns-v1.md). 기존 기본 경로의 안내이며 새 시각·행동 규범이 아니다. 미구현 불일치는 DESIGN.md와 UI Patterns의 연결된 목록에서 확인한다.

## 작업 순서

표에서 표면을 고른 뒤 아래 구현·예제·실제 사용처를 읽는다. 기존 토큰·variant·아이콘 관례 안의 선택은 묻지 않고 정한다. 새 표면 구조·기존 계약 변경·새 공통 상호작용·공개 Plugin API 변경만 소유자에게 올린다. 결과에는 선택한 공통 구현과 예외 이유를 적는다.

UI 원칙과 화면 종류별 바탕·여백은 [DESIGN.md](../../DESIGN.md)를 따른다. 큰 배치 변경은 실제 화면에서 검토한다.

## 공통 규칙

### 최소 폭 검수

지원 폭·깨지지 않음의 기준은 [DESIGN.md Layout](../../DESIGN.md#layout)을 따른다. 캡처는 1440px이 기본이며 640px은 배치가 바뀌는 변경에서만 남긴다. 기존 640px 자동 단언은 유지한다. 여러 패널의 의도한 overlay·닫기·focus와 넓은 창 권장 안내는 [레이아웃 계약](editor-layout-rules-v1.md#supported-viewport-and-input), [탐색기 계약](editor-ux-shell-v1.md#narrow-explorer-overlay-1455)을 따른다.

[shadcn 공식 스킬](https://github.com/shadcn-ui/ui/blob/main/skills/shadcn/SKILL.md)에서 현재 Base UI·제품 토큰 구성과 맞는 항목만 채택한다. 스킬은 설치하지 않으며 레지스트리 기본 외형을 가져오지 않는다. Litzio의 기존 권한 문서가 우선한다.

- Dialog에 `DialogTitle`을 둔다. 시각적으로 숨길 때는 `sr-only`를 사용한다([현재 Dialog 구성](../../apps/editor/src/components/ui/dialog.tsx), [단축키 제목](../../apps/editor/src/shell/KeyboardShortcutsDialog.tsx)).
- 작업 결과와 백그라운드 소식은 창의 알림 센터를 사용한다. 심각도 아이콘과 접근성 이름이 종류를 표시하며, 이동 동작은 보조 버튼이다.
- 입력 오류와 대화상자 실패는 [FieldError](../../apps/editor/src/ui/primitives.tsx) 말풍선을 컨트롤에 붙인다. 거절한 입력은 `aria-invalid`와 `aria-describedby`를 사용한다.
- 표 조건 오류는 필터 입력에 `FieldError`를 띄운다. 불러오는 중·렌더 실패·연결 불가는 기존 내용 자리에 `InPlaceStatus` 또는 `Status`를 사용한다. [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터)을 따른다.
- 새 flex/grid 형제 배치는 `space-x/y-*` 대신 토큰에 맞는 `gap-*`를 쓴다([DialogHeader/Footer](../../apps/editor/src/components/ui/dialog.tsx)).
- Tailwind로 같은 폭·높이를 지정할 때 `size-*`를 사용한다. 컨트롤 크기는 새 수치 대신 기존 size variant·토큰을 고른다([Button](../../apps/editor/src/components/ui/button.tsx)).

**선택지 묶음:** 부품 선택은 [DESIGN.md Components](../../DESIGN.md#components)를 따른다. [ChoiceGroup](../../apps/editor/src/components/ui/choice-group.tsx)의 세부 동작은 다음과 같다. 기존 Base UI Button 기반 view-toggle을 일반화해 토큰·28px track과 label 폭 예약을 재사용한다. 필수 단일 선택이며 재선택은 해제하지 않는다. 기존처럼 Tab은 각 버튼을 방문하고 Enter/Space로 선택한다. 화살표 선택이나 다중 선택은 현재 사용처에 없으므로 추가하지 않는다. 독립 서식·폭·Outline 토글, 탭·메뉴·문서 selection은 각 소유자의 계약을 유지한다. Plugin에는 공개하지 않는다(#1028).

## 공통 구현

아래 import는 `apps/editor` 내부용이다. [ADR-0022](../adr/0022-plugin-screen-code.md)에 따라 플러그인 화면 코드는 제공받은 ui.Button/Input/DataTable와 상속 토큰을 기본으로 사용한다. 화면 코드와 제공 부품의 현재 계약은 [플러그인 화면 계약](plugin-screens-v1.md)과 [UI 패턴](ui-patterns-v1.md)을 따른다. 실행 가능한 예제는 [ui-gallery.tsx](../../apps/editor/src/dev/ui-gallery.tsx)의 이름 있는 함수이며 상단 import와 함께 재사용한다. 예제의 로컬 상태 처리를 제품의 저장·초안 처리로 복사하지 않는다.

| 구현 / 실행 예제 함수 | 용도 / 비사용 | Editor import | 대표 사용처 / 권한 문서 |
| --- | --- | --- | --- |
| Button / `ControlExamples` | 일반 동작·compact·아이콘 버튼 / 탭·목록의 키보드 소유권 대체 아님 | `import { Button } from "@/components/ui/button"` | [Sidebar](../../apps/editor/src/shell/Sidebar.tsx), [공통 컨트롤](editor-visual-language-v1.md#shared-controls), [의도적 예외](editor-layout-rules-v1.md#deliberate-control-exceptions) |
| ChoiceGroup / `ChoiceGroupExamples` | 이름 있는 필수 단일 선택 / 독립 토글·탭·메뉴 대체 아님 | `import { ChoiceGroup } from "@/components/ui/choice-group"` | [NumberField](../../apps/editor/src/numbering-properties.tsx), [DocumentActions](../../apps/editor/src/shell/DocumentActions.tsx), 갤러리 선택 도구 |
| Input / `ControlExamples` | 한 줄 입력과 연결된 label·오류문 / multiline editor·select·checkbox 대체 아님 | `import { Input } from "@/components/ui/input"` | [PluginSettings](../../apps/editor/src/PluginSettings.tsx), [P05](ui-patterns-v1.md#p05-입력칸placeholder위계), [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터) |
| Dialog / `SurfaceExamples` | 독립 입력·focus 경계 / 단순 속성마다 새 모달을 만들지 않음 | `import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"` | [NewDialog](../../apps/editor/src/shell/NewDialog.tsx), [P12](ui-patterns-v1.md#p12-모달파일복구설정-범위) |
| Popover / `SurfaceExamples` | anchor 옆의 작은 표면 / 초안·적용 의미를 제공하는 engine 아님 | `import { Popover, PopoverContent } from "@/components/ui/popover"`; 예제 trigger는 `@base-ui/react/popover` | [MetadataProperties](../../apps/editor/src/metadata-properties.tsx), [P01](ui-patterns-v1.md#p01-속성-편집-표면과-위치), [가용 영역](editor-layout-rules-v1.md#form-content-viewport-782) |
| 설정 화면 레시피 | 설정 콘텐츠 열의 SettingsRow/Switch/Select; 자유 입력·동작은 Input/Button으로 조합하며 값·저장 시점은 호출자 소유 | `import { SettingsRow, SettingsSwitch, SettingsSelect } from "@/components/ui/settings"` | [본체 Settings](../../apps/editor/src/shell/SettingsDialog.tsx), 비서 설정 |
| DropdownMenu / `MenuExamples` | trigger에서 작업 선택 / 값 선택·자유 입력 폼 대체 아님 | `import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"` | [Sidebar](../../apps/editor/src/shell/Sidebar.tsx), [P10](ui-patterns-v1.md#p10-메뉴와-선택-도구) |
| ContextMenu / `MenuExamples` | 대상의 우클릭·Shift+F10 작업 / 주 동작의 유일한 진입점으로 사용하지 않음 | `import { ContextMenu } from "@/components/ui/context-menu"` | [DocumentTabs](../../apps/editor/src/shell/DocumentTabs.tsx), [P10](ui-patterns-v1.md#p10-메뉴와-선택-도구) |
| Tooltip / `ControlExamples`, `MenuExamples` | hover·keyboard focus 도움말 / label·필수 안내·오류문 대체 아님 | `import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip"` | [main의 TooltipProvider](../../apps/editor/src/main.tsx), [상태 규칙](editor-visual-language-v1.md#state-rules) |
| DangerConfirmation / `SurfaceExamples` | 파괴적 동작, Cancel 초기 focus·복귀 / 일반 정보 팝업 대체 아님 | `import { DangerConfirmation } from "@/components/ui/danger-confirmation"` | [공통 구현](../../apps/editor/src/components/ui/danger-confirmation.tsx), [P12](ui-patterns-v1.md#p12-모달파일복구설정-범위) |
| NotificationCenter / `NotificationExample` | 창 단위 작업·문서 알림·같은 종류 묶음 / 입력 오류 대체나 화면마다 center 추가 금지 | 제품에서는 `import { useNotifications } from "@/components/ui/notification-center"`; 직접 center 렌더링은 격리된 갤러리 예제용 | [MessageArea](../../apps/editor/src/shell/MessageArea.tsx), [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터) |
| 아이콘 / `ControlExamples` | 기존 동작의 Lucide 아이콘과 접근성 이름 / 새 SVG 체계·장식 의미 추가 아님 | `import { FileText, FolderOpen, Pencil, Plus, Settings, Trash2, MoreHorizontal } from "lucide-react"` | [Sidebar](../../apps/editor/src/shell/Sidebar.tsx), [Controls and spacing](editor-layout-rules-v1.md#controls-and-spacing) |

## 갤러리 열기와 검토

갤러리의 Tables·Screen parts는 현재 공용 부품의 합성 자료 예제이며 외부 서비스나 저장 성공의 증거가 아니다.

`pnpm editor` 실행 후 개발 서버의 `/ui-gallery`를 연다(기본 `http://localhost:5173/ui-gallery`). 범주, Light/Dark, Default/Hover·focus/Disabled/Error를 선택한다. Hover·focus는 포인터와 Tab으로 실제 상태를 확인한다. 지원되는 예제에만 disabled·error를 적용하며 선택 도구는 계속 사용할 수 있다. 테마 변경은 이 페이지의 메모리에만 적용한다.

생산 컴포넌트·CSS·토큰을 사용한다. 예제는 문서·설정·플러그인 요청을 쓰지 않는다. 제품 화면의 배치·selection·Undo·저장 계약을 검증하는 대체 화면은 아니다. 갤러리 shell만 개발 전용 CSS를 사용한다.

`main.tsx`의 `import.meta.env.DEV` 분기에서 동적 import하고 Tailwind의 source 검색에서 `src/dev`를 제외한다. `pnpm --filter @litzio/editor build` 후 `apps/editor/dist`의 JS/CSS에 `ui-gallery`, `Litzio UI gallery`, `gallery-dialog-name`이 없는지 확인한다. 개발 연결은 `pnpm browser:test ui-gallery`가 실제 Dialog 열기·닫기·focus 복귀로 검사한다. 외형은 수동 Light/Dark 검토이며 전수 조합·픽셀 CI를 추가하지 않는다([테스트 설계](../contributing/test-design.md)).

## 선택지 분류

현재 선택지의 역할 분류다. 같은 역할의 다중 선택 묶음은 없다.

| 사용처 | 분류 / 처리 | 이유 |
| --- | --- | --- |
| NumberField (그림·Mermaid·표·수식) | 필수 단일 선택 → ChoiceGroup | Automatic / Fixed 초안 값과 기존 콜백 유지 |
| DocumentActions | 필수 단일 선택 → ChoiceGroup | Read / Edit / Source 및 Markdown Text 보기; disabled·접근성 이름 유지 |
| UiGallery Theme·Example state | 필수 단일 선택 → ChoiceGroup | 메모리상의 한 값; 제품 공통 토큰 사용. 범주는 왼쪽 탐색 사용 |
| SelectionToolbar | 독립 서식 토글 유지 | Bold/Italic/Strike/Subscript/Superscript/Code는 editor mark 명령, Link는 편집 진입 |
| DocumentActions Wide / Outline | 독립 토글 유지 | 각각 별도의 표시 환경설정·패널 열기 |
| TableTools 행/열 손잡이 | 문서 selection·메뉴 anchor 유지 | 가변 문서 좌표, row/column selection과 메뉴 키보드 소유권 |
| DocumentPanel / DocumentTabs | 탭 예외 유지 | tablist/tabpanel 연결, roving focus와 Arrow/Home/End 계약 |
| CommandMenu / FolderDialog / Sidebar | 메뉴·listbox·tree 유지 | active item은 명령 탐색·파일/폴더 탐색이며 선택지 버튼 묶음이 아님 |
| BlockHandles / NodeView / DocumentTab / PluginTab | 대상·문서 활성 상태 유지 | hover/문서 selection/표시 수명; 선택지 컨트롤이 아님 |

## 화면별 구현 선택

비서 대화 선택(#3025)은 입력 상자 안의 ghost Button·Tooltip·DropdownMenu와 DropdownMenuRadioGroup을 쓴다.
현재 값은 Check, 선택한 segment나 눈금 막대의 큰 점으로 표시한다. 추론 강도는 단계가 많아도 한 줄이어야 해서 눈금 막대를 쓰고, 메뉴의 방향키와 닫힘을 지키려고 공용 Slider 대신 라디오 항목의 모습만 바꾼다. 대화별 선택·권한·복원은 [비서 계약](main-agent-v1.md#현재-한계)을 따른다.

| 상황 | 공통 구현·예외 | 동작을 소유하는 계약 |
| --- | --- | --- |
| 알림 묶음 | NotificationCenter의 내부 disclosure·ghost Button | [P07 묶음·마지막 닫기](ui-patterns-v1.md#같은-종류-묶음과-마지막-닫기) |
| AI 설정 | SettingsSelect·ghost Button·모델 Dialog·Input·FieldError(Ollama 진단의 주소) | [비서 설정](main-agent-v1.md#연결과-설정), [P05](ui-patterns-v1.md#p05-입력칸placeholder위계) |
| Desktop 연결·진단·종료 | DesktopDaemon의 NotificationCenter, 복구 Dialog·Row(fact)·Status plain·details·Button·DangerConfirmation, 서비스 카드의 HostStatus·Button, 정보의 Row·Section·details, main의 native 종료 확인 | [Desktop 로컬 연결](desktop-distribution-v1.md#desktop-local-connection), [공유 daemon](desktop-distribution-v1.md#shared-daemon-desktop) |
| 저장 표기 안내 | 탭 줄의 ghost icon-sm Button·Lucide FileDiff·공용 Tooltip, 저장 후 기존 상태 Tooltip | [P07](ui-patterns-v1.md#p07-입력-오류와-알림-센터) |
| 저장·복구 비교 | VisualCompare·DocumentEditor Read NodeView·ChoiceGroup·Button·Tooltip; unchanged-run disclosure만 ProseMirror decoration 소유 native button 예외. editor 위치 mapping 안에 유지 | [저장 비교](editing-session-save-v1.md#pre-save-visual-comparison-1201), [복구 비교](editing-session-save-v1.md#recovery-visual-comparison-1201) |
| 탭 전체화면 | 제목 줄의 공용 compact ghost icon Button·Lucide Maximize/Minimize·Tooltip. 전체화면과 비서 버튼은 두 모드에서 같은 위치 | [Editor UX Shell](editor-ux-shell-v1.md#tab-full-screen-2037) |
| PDF 읽기 | task tab·DocumentTabs·Button·Tooltip·Input·InPlaceStatus·HighlightSetMenu. 원본 종이는 테마와 무관하게 흰색 PDF paper 역할 | [Shell PDF](editor-ux-shell-v1.md#read-only-pdf-tabs-1337), [Host](filesystem-host-boundary-v1.md#pdf-byte-preview-1337) |
| HTML 읽기 | 작업 탭·DocumentTabs·TabFileMenu·InPlaceStatus. 본문은 원본 HTML 프레임을 사용하고 새 도구 줄을 추가하지 않는다. | [HTML 탭](editor-ux-shell-v1.md#read-only-html-tabs-2115) |
| Jira 계정 연결 | 설정 Dialog의 계정 연결 분류. SettingsCategoryHeader·Row·SectionCard·Status plain·DetailsTip·Input·SettingsSelect·Button·FieldError·DangerConfirmation을 쓴다. 로그인은 Desktop의 웹 세션을 쓴다. | [계정 연결](plugin-stage1-v1.md#계정-연결) |
| Desktop 웹 탭 | 주 창 CommandCenter·DocumentTabs·TabFileMenu. 새 탭은 PanelScroll·ghost Button·DropdownMenu·ContextMenu·이름 바꾸기 Dialog, 주소 줄은 Button·Input·Tooltip·FieldError와 입력 초점을 유지하는 제안 listbox, 연결 실패는 InPlaceStatus. 페이지 안 찾기는 주소 줄 아래 한 줄이며 문서 찾기와 같은 FindControls를 쓴다. 문서 링크는 본문의 CommandMenu를 쓴다. 저장 및 복구의 로그인 정보는 Row·DetailsTip·outline sm Button과 DangerConfirmation을 쓴다. 앱 화면이 WebContentsView와 겹치면 메모리의 정지 화면으로 바꾼다. | [웹 탭](editor-ux-shell-v1.md#web-tabs-3032) |
| 자료와 문서 블록 대조 | 플러그인 `ui.LinkedDocumentView`와 기존 DocumentView·Button·블록 윤곽. 자료 내용과 분류 표시는 화면 코드가 제공 | [연결 띠 계약](plugin-screens-v1.md#자료와-문서-블록의-연결-띠) |

### 갤러리 탐색과 네이티브 목록

왼쪽 탐색은 Controls / Surfaces / Menus / Notifications / Tables / Screen parts를 선택하며 기본은 Controls다. ghost/sm Button과 Settings의 settings-navigation·aria-current 패턴을 쓴다. Theme·Example state는 ChoiceGroup이며 안내는 키보드로 여는 Example guidance disclosure에 둔다. 묶음 전환은 해당 예제 상태를 초기화하고 테마·상태 선택은 갤러리 수명 동안 유지한다.

필터는 DataTable·Popover·native form-select를 사용한다. 공통 form-select option은 surface/text 역할을 함께 지정해 네이티브 펼침 목록의 대비를 유지한다. SettingsSelect·DataTable도 같은 레시피를 공유한다.

## 범위 밖

기존 컴포넌트 리디자인·반복 조합 공통화·플러그인 검사 확대는 이 결정표의 제공 기능이 아니다.

## 이름·값과 상태 부품 선택

| 표시할 정보 | 공통 구현 | 갤러리 |
| --- | --- | --- |
| 이름과 값·설정 한 줄 | Row (SettingsRow는 같은 구현), ui.Row | Shared parts의 item·fact·좁은 열 |
| 여러 줄의 묶음 | Section, ui.Section | Shared parts의 표시 방식 |
| 패널의 구역 머리 | PanelHeader; 작업 탭은 TaskHeader | Shared parts의 머리 |
| 사람의 말로 된 상태 | Status, ui.Status; HostStatus도 같은 표시 | Shared parts의 pill·plain·tinted × 다섯 tone |
| 포함 여부와 여러 줄 의견 | Checkbox, Textarea (ui.Checkbox, ui.Textarea) | Shared parts의 연결과 작업 상태, 업무 흐름의 요일·여러 줄 값 |

1440px 갤러리에서 상태와 입력([밝음](assets/screen-parts-2522/after-status-1440-light.png) · [어두움](assets/screen-parts-2522/after-status-1440-dark.png)), 현재 항목에 hover와 키보드 초점이 겹친 목록([밝음](assets/screen-parts-2522/after-list-1440-light.png) · [어두움](assets/screen-parts-2522/after-list-1440-dark.png))을 확인할 수 있다.

규칙과 남은 화면 적용은 [DESIGN Components](../../DESIGN.md#components)를 따른다.
