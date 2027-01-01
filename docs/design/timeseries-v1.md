# 시계열 조회

- Status: Implemented
- Last verified: 2026-12-29 Host 시험에서 상위 묶음 이름의 검증과 변환본 재사용, info·view·measure 응답을 확인했다.
- Scope: [ADR-0026 결정 2~5](../adr/0026-timeseries-viewer.md)와 [ADR-0028 3절](../adr/0028-timeseries-open-paths.md)에 따른 [Host 공용 작업](../adr/0015-shared-host-operations.md). CSV의 시각과 값은 원본 열의 단위를 따르고 해석기의 시각은 초다.

## 호출

[HTTP Host](http-host-v1.md)의 `POST /api/timeseries`에 JSON을 보낸다. CLI의 `info`, `measure`, `view`, `readers`, `definition` 조회는 파일을 하위 명령 바로 뒤에 적을 수 있다. `--host`와 `--json`은 두 방식 모두 필수다. CLI는 시계열·정의 파일 경로를 그대로 보낸다. 상대 경로는 Host 작업 디렉터리 기준이다. Host가 읽고 접근 범위를 검사하며 연결 실패 시 로컬에서 다시 실행하지 않는다. 직접 조회에서 `source`로 거절되면 CLI는 요청한 경로와 메시지의 `document.path` 또는 `references`의 `path`를 확인하라는 안내를 덧붙인다. 별도로 파일 존재 여부를 검사하지 않는다.

```sh
litzio timeseries view samples.csv --time-column Elapsed --signal voltage --signal current --start 0 --end 2 --width 800 --host http://127.0.0.1:8080 --json
litzio timeseries measure sample.test.bin --reader fixture.stream.read --definition a.def --signal A --start 0 --end 1 --host http://127.0.0.1:8080 --json
```

- `measure`와 `view`는 `--signal`을 신호마다 한 번씩 쓰고 `--start`와 `--end`에 유한한 십진수를 준다. 음수도 허용한다. `--`로 시작하는 신호는 `--signal=--name`처럼 쓴다. `view`에는 `--width`도 필요하다.
- `info`와 위 두 질의에서 CSV는 `--time-column <열>`과 `--header-row <줄> --delimiter <구분자>` 쌍을 독립적으로 지정할 수 있다. 구분자는 쉼표, 세미콜론, 탭 또는 `tab`이다. 해석기는 CSV 옵션 없이 `--reader <전체 작업 이름>`과 필요한 `--definition <파일>`을 쓴다.
- `readers`에는 `--remembered-only`로 연결된 해석기만 요청할 수 있다. `definition`은 `--reader <전체 작업 이름>`을 받아 get만 수행한다.
- 알 수 없는 옵션, 신호 외 옵션 반복, 같은 신호 중복, 직접 입력과 `--input`의 혼용은 거절한다.

모든 작업은 `action`을 뺀 JSON 파일로도 요청할 수 있다. CLI는 `--input` 파일에 잘못된 UTF-8이 있으면 전송 전에 거절한다. 첫 번째 보기와 같은 요청은 다음과 같다.

```sh
litzio timeseries view --input query.json --host http://127.0.0.1:8080 --json
```

```json
{"path":"samples.csv","timeColumn":"Elapsed","signals":["voltage","current"],"start":0,"end":2,"width":800}
```

| 작업 | action 및 CLI 하위 명령 | 공통 입력 외 필수 입력 | groups 안의 data |
| --- | --- | --- | --- |
| timeseries.info | info | 없음 | 생략 |
| timeseries.view | view | signals, start, end, width | 신호별 {name, columns, before?, after?} 배열 |
| timeseries.measure | measure | signals, start, end | 신호별 {name, count, mean, rms, min, max} 배열 |

위 세 질의는 Host의 `path`와 선택적인 `timeColumn`, `csv`를 받는다. 매번 Root 접근을 검사한다. `signals`는 축과 제외 열을 뺀 신호 이름을 중복 없이 한 개 이상 담으며 결과는 그 순서를 따른다. 이름은 정확히 비교한다.

## 플러그인 해석기

[ADR-0027](../adr/0027-timeseries-presets-readers.md)과 [ADR-0028 1·2절](../adr/0028-timeseries-open-paths.md)에 따라 같은 HTTP 경로와 CLI 하위 명령을 쓴다. [해석기 등록과 전송](plugin-stage1-v1.md#시계열-해석기-2467)은 플러그인 계약을 따른다.

| 작업 | action 및 CLI | 입력과 성공 결과 |
| --- | --- | --- |
| timeseries.readers | readers | `{path,rememberedOnly?}`의 파일 이름에 맞는 `readers`. 각 항목은 전체 작업 이름 operation, title, plugin, pluginName, extensions, 선택 definitionExtension과 일치하는 최대 확장자 구간 수 depth |
| timeseries.definition | definition | `{path,reader,mode,definition?}`에서 mode는 get, save, delete 중 하나 |
| timeseries.info, view, measure, preset-list | 같은 하위 명령 | 기존 요청에 전체 작업 이름 reader와 필요한 definition 경로를 추가한다. csv, timeColumn, preview는 함께 쓸 수 없다. |

`readers`는 기본적으로 파일 이름만 보고 신뢰하고 켠 해석기를 모두 반환한다. `rememberedOnly`는 선택적 불리언이며 기본값은 false다. true이면 Root 접근을 검사하고 원본 정규 경로의 [로그별 연결](#정의-파일-기억)이 있는 해석기 중 현재 정의 파일을 요구하는 것만 반환한다. 마지막으로 쓴 정의 파일 후보는 연결로 세지 않는다. 연결이 하나도 없으면 플러그인을 시작하거나 기다리지 않고 빈 목록을 돌려준다. 원본·정의 파일·설치본 변경 여부는 이 목록으로 판단하지 않고 `definition`의 get과 실제 조회에서 검사한다.

기본 열기 후보는 depth가 가장 큰 항목들이다. 자동 선택이나 실패 뒤 다른 해석기 실행은 하지 않는다. 실제 조회 시 매번 확장자, 두 파일의 Root 접근과 해석기 신뢰·활성을 검사한다. receipt에는 operation과 outcome, 대상 path, 지정한 reader와 읽은 입력의 revision, definition 및 definitionRevision을 담는다. 해석기를 사용할 수 없거나 표본이 잘못되면 reader, 정의 파일 선택이 필요하면 definition으로 거절한다.

해석기나 플러그인 프리셋이 필요한 요청은 [켜진 플러그인을 시작](plugin-stage1-v1.md#수명과-공용-작업)하고 준비를 기다린 뒤 답한다. `readers`는 위의 빈 연결 목록으로 끝나는 경우를 제외하고 확장자가 맞는 해석기를 주는 플러그인을, 이름을 지정하지 않은 `preset-list`는 프리셋을 등록한 플러그인을 모두 기다린다. 해석기나 플러그인 프리셋의 이름을 지정하면 그 플러그인만 기다린다. 시작에 실패한 플러그인은 빼고 답한다. 해석기를 지정하지 않은 `info`, `view`, `measure`와 사용자 프리셋 이름을 지정한 조회는 플러그인을 시작하거나 기다리지 않는다.

```json
{"path":"sample.test.bin","reader":"fixture.stream.read","definition":"a.def","signals":["A","B"],"start":0,"end":1}
```

- info는 모든 묶음을 주고 view와 measure는 요청한 신호가 속한 묶음별로 같은 구간을 조회한다. `groups`의 `group`은 최초 선언 순번이다. 해석기가 묶음에 `name`을 지정하면 info·view·measure에 그 이름도 담는다. 이름은 공백 외 문자가 있는 한 줄 문자열이고 중복을 허용한다. 묶음 이름을 보내는 해석기는 `--min-sdk 0.55.0` 이상으로 게시한다. 신호 이름은 모든 묶음에서 고유하다. 각 묶음의 data는 요청한 순서다. preset-list도 전체 신호 이름을 비교하며 CSV 읽기 설정이나 축을 지정한 배치는 제외한다.
- 해석기가 보낸 [상위 묶음 이름](plugin-stage1-v1.md#시계열-해석기-2467) `parent`는 변환본에 보존하고 `info`·`view`·`measure`의 해당 묶음에 그대로 싣는다. 이 항목이 없는 변환본도 그대로 읽으며 묶음 순번과 신호 이름은 바뀌지 않는다.
- `info`의 `groups[].signals[]`에는 해석기가 `step`·`digital` 신호에 보낸 `valueNames`가 있으면 변환본을 다시 열 때도 그대로 담는다. 각 항목은 `{value, name}`이며 `value`는 행의 물리값, `name`은 그 값의 이름이다. `view`와 `measure`의 신호 설명에는 `valueNames`를 싣지 않는다.
- 첫 전송을 시간순 Parquet 조각으로 닫고 partial로 공개한다. 이후에는 묶음별로 행을 모아 시각을 포함한 65,536칸에 도달한 전송 뒤 그 묶음만 조각으로 닫는다. 완료 시 남은 행도 닫는다. conversion은 state만 준다. 공개된 행이 있으면 axis에 초 단위 start와 end가 있고 uniform은 interval도 준다. 행이 없으면 start와 end를 생략한다. 부분 변환 중 선택한 어느 한 묶음이라도 요청 구간을 덮지 못하면 측정 전체를 converting으로 거절한다. 명시한 null에만 기존 결측 규칙을 적용한다.
- 변환본은 원본 revision, 해석기 전체 이름과 설치본 digest, 정의 파일 revision으로 구별한다. 각 revision은 정규 경로·크기·수정 시각을 반영한다. 변환 중 입력이 바뀌면 중단한다. 마지막 상태와 남은 행을 확인한 뒤 ready가 된다.

### 정의 파일 기억

`timeseries-definitions.json`에 JSON 구문 오류가 있으면 연결과 후보가 없는 것으로 보고 정의 파일을 직접 고를 수 있다. 구문 오류가 있는 동안에는 새 선택을 기록하거나 기존 기록을 지우지 않는다. 읽기 권한 등 입출력 오류는 요청 실패로 알린다.

- 명시적 저장(`mode: "save"`)은 손상된 연결 기록에 저장할 수 없다는 사유와 함께 거절한다. HTTP 400, `receipt.outcome: "refused"`, `code: "definition"`이며 CLI는 1로 종료한다.
- 직접 선택한 정의를 자동으로 기억하는 `info`·`view`·`measure`는 조회 결과와 함께 `definitionWarning: "invalid-json"`을 돌려준다. 변환 중이면 응답 시점의 기록을 확인하고 완성본을 재사용하면 기억을 시도한 결과를 알린다. `remember: false` 요청에는 이 경고를 넣지 않는다.

정의 파일이 필요한 해석기에서 `definition` 작업의 get은 같은 원본 정규 경로와 해석기 작업의 유효한 연결을 `definition`으로 돌려준다. 연결이 없는 새 로그에는 해당 해석기가 마지막으로 변환을 마친 파일을 `candidate`로만 준다. 선택 이력이 없으면 둘 다 생략한다. 원본이나 설치본, 정의 파일이 바뀌거나 정의 파일 접근이 불가능하면 각각 reason에 source-changed, reader-changed, definition-changed, definition-unavailable을 준다.

HTTP 조회에서 definition을 생략하면 같은 로그의 유효한 연결만 재사용한다. 명시한 경로가 우선이고 null은 기억을 쓰지 않는다. CLI 조회는 필요한 경로를 항상 명시한다. info에는 사용한 definition과 자동 재사용 여부 remembered가 들어간다.

Host 사용자 데이터의 `timeseries-definitions.json`에 변환 완료 시 두 기록을 함께 갱신한다. 캐시 비우기는 기억을 지우지 않는다. save는 definition을 명시하고 같은 두 입력과 설치본의 완성본이 있어야 한다. 정의 경로를 명시한 info·view·measure가 완성본을 재사용해 성공한 경우에도 두 기록을 함께 갱신한다. 열린 탭이 같은 정의로 다시 보내는 info·view·measure에 `remember: false`를 지정하면 그 요청은 기억을 갱신하지 않는다. 기억을 지운 뒤 확대하거나 측정해도 연결이 복원되지 않는다. delete는 현재 연결을 지우고 마지막 기록도 같은 정의 파일이면 함께 지운다. get과 delete에는 definition을 보내지 않는다.

## 자료와 수치

UTF-8 CSV(LF 또는 CRLF)의 앞 1 MiB 안에 머리 줄과 첫 표본이 있어야 한다. 파일 끝에서 끝나는 줄도 완전한 줄이다. 앞의 설명은 건너뛴다. 쉼표, 탭, 세미콜론마다 비수치 이름이 두 개 이상이고 뒤에 같은 너비의 표본 행이 이어지는 머리 줄을 찾는다. 이름 앞뒤 공백과 감싼 큰따옴표 한 쌍은 제거한다. 빈 이름, 이름 안의 구분자·큰따옴표·줄바꿈과 여러 줄에 걸친 표본은 지원하지 않는다. [중복 이름에 번호를 붙인 열 이름](../adr/0028-timeseries-open-paths.md#판정과-정정)은 후보 목록, 신호 조회, 프리셋 대조, 시간 열 지정에 공통으로 쓴다.

- `{"csv":{"headerRow":3,"delimiter":"\t"},"timeColumn":"T"}`는 파일 첫 줄을 1로 세어 3행부터 탭으로 나누고 T를 축으로 쓴다. `csv`를 주면 두 필드가 모두 필요하다. 시간 열만 지정할 수도 있다.
- 시간 열을 생략하면 앞부분의 완전한 표본 두 행 이상에서 유한하고 줄어들지 않으며 한 번 이상 늘어나는 열을 찾는다. 이름에 대소문자 구분 없이 Elapsed가 든 열이 있으면 그 후보만 남긴다. 머리 줄·구분자·축 조합이 하나로 좁혀져야 자동 변환한다.
- `{"csv":{"headerRow":1,"delimiter":";","axis":"row"}}`는 첫 데이터 행부터 1씩 증가하는 행 번호를 축으로 삼는다. 원본의 모든 수치 열이 신호 후보이며 `timeColumn`을 함께 지정할 수 없다.
- 자동 판정이 모호하거나 표본이 부족하면 변환 없이 `settings`로 거절한다. `info`에 `preview:true`를 보내면 판정이 가능해도 같은 형식으로 미리 본다. `preview`는 앞 20줄까지의 `{row,text}`, `candidates`는 `{headerRow,delimiter,names,timeColumns}` 배열이다. names는 나눈 열 이름, timeColumns는 Elapsed 우선순위를 적용하기 전의 시간 열 후보 이름이다. 구조가 맞지 않으면 `csv`, 지정한 시간 열이 없으면 `column`으로 앞부분과 후보를 함께 준다.
- 축의 빈 칸·문자·NaN·무한대·역행은 행과 이유를 알리고 `time`으로 거절한다. 행 너비 불일치는 `csv`로 거절한다. 신호의 빈 칸·NaN·무한대는 `null`로 두며 채우거나 행을 빼지 않는다. 문자 값이 하나라도 있는 열은 그 조각부터 전체 조회에서 제외한다. 끝까지 값이 모두 결측인 열은 완료 시 `empty`로 제외한다. 수치 신호가 하나도 남지 않으면 `csv`로 거절한다.

시각과 값은 binary64 근삿값이다. 정수 안전 범위(±9007199254740991)를 벗어나는 시각은 거절한다. CSV에서는 변환 후 같은 값이 되는 연속 시각도 허용한다. 같은 시각의 표본을 합치거나 정렬하지 않고 파일 순서대로 모두 보기와 측정에 포함한다. 높은 정밀도의 시각은 계약상 십진 문자열로 구분하며 이 CSV 작업은 그런 문자열 입력과 출력을 지원하지 않는다. 계산 결과가 유한하지 않으면 JSON 문자열 `"NaN"`, `"Infinity"`, `"-Infinity"`를 사용한다. `null`은 표본이 없는 통계에만 쓴다.

## 응답과 진행 상태

성공은 HTTP 200이다. CLI의 `info`는 현재 변환 상태를 바로 반환한다. `view`와 `measure`는 부분 응답 또는 측정의 `converting` 거절을 받으면 같은 Host에 `info`로 진행 상태를 조회한다. 변환 중에는 stderr로 진행 상황을 알리고, 변환이 끝나면 원래 질의를 다시 보낸다. 두 명령은 `ready` 결과만 stdout에 JSON 한 건으로 출력하고 0으로 종료한다. 다른 거절이나 오류가 발생하면 대기를 끝내고 실패를 알린다.

- `receipt`는 operation, outcome(`success`), 요청 path, revision, reused를 담는다. revision은 정규 경로·크기·수정 시각의 해시다. CSV와 해석기의 `info` 성공 receipt에는 크기와 나노초 단위 수정 시각의 해시 `sourceStamp`도 있다. 열린 탭의 파일 경로를 탐색기에서 변경한 경우에만 이전 경로와 새 경로의 `sourceStamp`와 정의 파일 revision을 대조한다. 같은 경로의 조회와 변환본 캐시는 경로를 포함한 revision을 사용한다. reused는 완성된 변환본을 다시 읽었는지 나타낸다.
- `conversion`은 state, bytes(공개한 부분까지의 원본 바이트 수), size(전체 크기)를 담는다. 첫 호출은 앞부분을 변환한 뒤 응답한다. `partial`이면 같은 Host에서 같은 파일과 축으로 다시 조회한다. 뒷부분 검증에 실패하면 다음 조회가 오류를 반환하며 앞선 부분 결과는 폐기한다. `ready`에서 전체 결과가 확정된다.
- `csv`와 `timeColumn`은 확정한 설정이다. 행 번호 축에서는 timeColumn을 생략하고 axis.name은 row다. `excluded`는 `{name,reason:"text",row}`(첫 문자 값의 파일 줄 번호) 또는 `{name,reason:"empty"}` 배열이다. 이후 조회에서 제외 목록이 늘어나면 해당 신호의 부분 결과를 버린다. 제외 신호를 지정하면 `column`과 해당 제외 사유를 준다.
- `groups`의 각 묶음은 자체 axis와 signals를 갖는다. CSV는 한 묶음이며 axis는 `{kind:"explicit", name, start, end}`로 현재 읽을 수 있는 첫·마지막 시각을 포함한다. signals는 `{name, kind:"analog"}` 배열이다.
- 두 질의의 구간은 **[start, end)** 이다. start와 end는 유한한 수이며 start가 작아야 한다. Host 보기는 변환 중에도 공개된 표본을 반환한다. `partial`일 때 axis.end 뒤는 미변환 구간이다. axis.end까지 표본이 없는 구간과 구별한다.
- 보기는 구간을 width(1~65536 정수)개의 같은 폭으로 나눈다. columns에는 해당 신호의 유효 표본이 있는 열만 pixel(0부터) 순으로 담는다. 각 열의 first, last, min, max는 각각 `{time, value}`이며 유효값에서만 뽑고 극값이 같으면 이른 시각을 택한다. CSV에서 시각까지 같으면 파일에서 먼저 나온 극값을 택한다. 같은 시각의 first는 먼저 나온 행, last는 나중에 나온 행을 따른다. 이전 유효 열의 마지막 값과 이번 열의 첫 값 사이에 결측이 있으면 `gapBefore:true`, 열 안에 결측이 있으면 `gapInside:true`를 붙인다.
- 보기의 `before`와 `after`는 같은 묶음에서 구간 바로 앞 행과 바로 뒤 행의 `{time, value}`다. 구간 안에 표본이 없어도 준다. 그 행이 없거나 값이 결측이면 생략하고 더 먼 유효값을 찾지 않는다. 구간의 첫 행이 결측이면 `before`를, 마지막 행이 결측이면 `after`를 생략하므로 주어진 이웃은 구간 안의 가장 가까운 유효 표본과, 구간에 행이 없으면 서로 이어진다. CSV에서 시각이 같은 행이 여럿이면 앞쪽은 파일에서 나중에, 뒤쪽은 먼저 나온 행이다. `partial`에서 아직 변환하지 않은 뒤쪽 행은 생략한다. 측정에는 넣지 않는다.
- Host는 `partial`일 때 요청 구간 전체가 공개 범위에 들어오는 경우(`axis.start ≤ start`이고 `end ≤ axis.end`)에만 측정한다. 그 밖에는 통계를 반환하지 않고 `converting`으로 거절한다. `ready`이면 파일 밖까지 걸친 요청도 전체 자료를 기준으로 계산한다. 측정은 신호별 원본 유효 표본의 개수, 산술평균, 제곱의 평균의 제곱근, 최솟값과 최댓값을 준다. 표본이 없으면 count는 0이고 나머지 통계는 null이다.

## 오류와 캐시

같은 Host의 요청은 진행 중이거나 성공한 DuckDB 초기화를 공유한다. 초기화가 실패하면 그 결과를 기다리던 요청은 실패하고 다음 요청에서 초기화를 다시 시도한다.

작업 오류는 `{receipt:{operation,outcome},code,error}`로 돌려준다. CLI 종료값은 1이다. 작업을 정하기 전의 operation은 `timeseries`다. HTTP 본문 해석과 전송 오류는 기존 Host 처리를 따른다.

| HTTP | outcome | code | 의미 |
| --- | --- | --- | --- |
| 400 | refused | request, column | 잘못된 작업·구간·신호 목록·너비 또는 알 수 없는 열 |
| 400 | refused | definition | 정의 파일 선택 필요, 완성본 없음 또는 연결 기록 손상으로 명시적 저장 불가 |
| 400 | refused | source, changed | 접근할 수 없는 파일, 해석기 없이 조회한 CSV 외 파일 또는 조회 중 원본 변경 |
| 400 | refused | converting | 변환 중 측정 요청 구간이 공개 범위를 벗어남 |
| 400 | refused | settings | 읽기 설정 선택 또는 미리 보기 |
| 400 | refused | csv, time | 머리 줄·수치 행 오류 또는 시간축 오류 |
| 500 | failed | engine | 변환·저장·질의 실행 실패 |

시계열 화면에서 `csv`, `time` 오류를 표시할 때는 Host의 `error` 문장을 쓴다. 문장이 비어 있으면 코드별 기본 안내를 보여 준다. 단, 기본 열기의 [해석기 선택과 파일 정보](timeseries-viewer-v1.md#열기와-수명)에서 머리 줄 후보 목록(`candidates`)이 비어 있으면 열 이름이 있는 줄을 찾지 못했다고 안내한다.

Host는 원본을 읽기 전용으로 열고 Host 데이터의 `timeseries` 아래에 시간순 Parquet 조각과 완성 목록을 둔다. 원본 revision, 확정한 머리 줄·구분자·축 종류와 시간 열 이름, 읽기 규칙 버전으로 구별한다. 자동과 수동의 설정이 같으면 공유하며 완성 목록에 제외 사유와 조각별 첫·마지막 시각도 보관한다. 보기의 이웃 행은 이 시각으로 고른 조각에서만 읽는다. DuckDB가 읽을 캐시 경로의 대괄호·별표·물음표는 문자 그대로 처리한다. DuckDB는 Parquet 메타데이터를 캐시한다. 변환 실패나 Host 종료 시 미완성 조각을 정리하고 같은 원본을 다시 열 때 이전 revision과 중단된 해당 변환의 잔여 파일을 지운다. 같은 크기와 수정 시각으로 원본을 덮어쓴 경우는 구별할 수 없다.

### 사용자 프리셋

[ADR-0027 결정 1·2·6](../adr/0027-timeseries-presets-readers.md)에 따라 Host 사용자 데이터의 `timeseries-presets/`에 배치만 `<name>.json`으로 저장한다. UTF-8이며 캐시 비우기와 자동 정리 대상에서 제외한다. 위와 같은 HTTP 경로와 CLI 호출을 쓰며 CLI는 변환 완료를 기다리지 않는다.

| 작업 | action 및 CLI 하위 명령 | 입력 | 성공 결과 |
| --- | --- | --- | --- |
| timeseries.preset-save | preset-save | `{name,preset,overwrite?}` | `name`, 저장한 `path`, 파일 내용의 SHA-256 `revision` |
| timeseries.preset-list | preset-list | `{path,csv?,timeColumn?,name?}` | 일치 비율 내림차순의 `candidates` |
| timeseries.preset-list | preset-list | `{}` | CSV 설정이 있는 프리셋의 `readings` |
| timeseries.preset-delete | preset-delete | `{name}` | 삭제한 `name` |

저장과 삭제의 성공 receipt에는 operation·outcome과 성공 결과를 담는다. 같은 이름은 불리언 `overwrite: true`로만 덮어쓴다. 경로 없는 조회는 파일을 열지 않고 operation·outcome과 함께 `readings`에 name, source, csv, 지정한 timeColumn, 플러그인이면 label과 pluginName만 돌려준다. 경로가 있는 조회 receipt에는 operation·outcome, 요청 path와 지정한 name, CSV revision과 reused를 담는다.

저장 요청 예시

```json
{"name":"기본","preset":{"csv":{"headerRow":1,"delimiter":","},"timeColumn":"Elapsed","graphs":[{"signals":["A","B"],"y":[-5,5]},{"signals":["C"]}],"colors":{"A":"teal"},"displayNames":{"A":"출력 전압"},"collapsed":["table"]}}
```

- `graphs`와 각 그래프의 `signals`는 비어 있지 않은 배열이며 순서를 보존한다. 선택 항목인 `y`는 작은 값부터 유한한 수 두 개이며 생략하면 자동 범위다. `collapsed`는 접을 영역 `signals`, `table`을 중복 없이 담으며 생략할 수 있다.
- 선택 항목 `displayNames`는 원래 신호 이름을 화면에 표시할 이름에 대응시킨다. 값은 앞뒤 공백, 제어 문자(U+0000~001F), 줄바꿈과 짝이 없는 서로게이트가 없는 비어 있지 않은 한 줄이다. 서로 다른 신호에 같은 값을 쓸 수 있다. `preset-list`의 후보별 `preset`에 그대로 돌려준다. 신호 대조와 조회에는 원래 이름을 쓰며 적용할 그래프에 없는 신호의 표시 이름은 무시한다.
- 선택 항목 `colors`는 신호 이름을 직접 고른 색 이름에 대응시킨다. `blue`, `red`, `green`, `violet`, `amber`, `plum`, `teal`만 허용한다. 신호 일치는 `graphs`로만 판단하며 적용할 그래프에 없는 신호의 색은 무시한다. 색을 생략한 신호는 자동 배정한다.
- 배치의 선택 항목 `csv`는 info와 같은 머리 줄·구분자·행 번호 축 형식이다. 행 번호 축은 timeColumn과 함께 지정할 수 없다.
- 조회 입력의 path, csv와 timeColumn에는 Root 검사를 포함한 `info` 규칙을 적용한다. 프리셋마다 제외되지 않은 열에서 배치의 timeColumn을 빼고 신호 이름을 정확히 비교한다. 행 번호 축이면 열을 빼지 않는다. timeColumn을 생략하면 csv가 있는 배치는 자동 판정 축을, 둘 다 없는 배치는 현재 축을 따른다. 다른 설정으로 적용할 때는 선택한 설정으로 다시 대조하고 같은 원본 revision의 `info`에 성공해야 한다. 후보 조회는 새 축의 증가 여부까지 검사하지 않는다.
- 신뢰하고 켠 플러그인의 [등록 배치](plugin-stage1-v1.md#시계열-프리셋-2455)도 같은 판정에 넣는다. 플러그인 후보는 `source:"plugin"`과 `plugin`(플러그인 ID), `pluginName`(신분증의 표시 이름), `id`(등록 ID), `label`(프리셋 표시 이름)을 주고 `name`은 `<plugin>/<id>`다. 단일 조회에도 이 이름을 쓴다. 예를 들어 `"name":"fixture.signals/start"`다. 이 형식은 조회에만 허용한다. 저장과 삭제는 사용자 이름만 받는다. 끄거나 등록 신뢰를 잃으면 다음 조회부터 제외한다.
- 사용자 후보는 `{source:"user",name,preset,revision,matched,missing,ratio}`다. 두 출처 모두 원래 배치와 프리셋 파일 revision, 처음 나온 순서로 중복을 뺀 일치·누락 이름, 전체 요청 이름 중 일치한 비율을 준다. 동률이면 `name`순이다. 시간축 열이 없거나 일치 신호가 없으면 제외한다. name을 지정하면 그 파일만 같은 기준으로 비교한다. 제외된 경우 빈 candidates와 함께 `reason`(`missing-axis` 또는 `no-match`), matched, missing, 프리셋 revision을 준다.
- name 없이 조회하면 사용자 파일 중 배치 형식이 잘못됐거나 일반 파일이 아닌 항목은 건너뛰고 그 이름을 `invalid` 배열에 담는다. 해당 항목이 없으면 빈 배열을 준다. 이름을 지정해 이런 항목을 조회하면 `preset`으로 거절한다.
- 빈 이름·앞뒤 공백·경로 구분자·`..`·끝의 점·Windows 금지 문자와 예약 이름, 빈 열 이름, 잘못된 형식과 알 수 없는 필드는 `request`로 거절한다. 덮어쓰기 미지정 충돌, 조회·삭제할 이름 부재, 프리셋 폴더의 링크와 저장·삭제 대상의 링크는 `preset`으로 거절한다(HTTP 400, refused). 파일 입출력 실패는 `engine`이다.

### 캐시 관리

같은 HTTP 경로와 CLI의 `timeseries` 하위 명령을 사용한다. 다음은 CLI의 `--input` 파일 내용이다. HTTP에서는 여기에 하위 명령 이름을 `action`으로 넣는다.

| 작업 | action 및 CLI 하위 명령 | 입력 | 성공 결과 |
| --- | --- | --- | --- |
| timeseries.cache-info | cache-info | `{}` | 항목 수 `entries`, 파일 크기 합계 `bytes`, 상한 `maxBytes` |
| timeseries.cache-clear | cache-clear | `{"all":true}` 또는 `{"path":"samples.csv"}` | 지운 항목 수 `removed`, 사용 중이라 건너뛴 항목 수 `skipped` |

성공 응답의 `receipt`에는 operation과 outcome(`success`), 비우기에는 요청한 all 또는 path도 담는다. CLI는 변환을 기다리지 않고 JSON 한 건을 출력한다. 전체 비우기는 해당 Host의 캐시 전체에 적용한다. 파일 하나를 지정하면 질의와 같은 Root 검사와 경로 정규화를 거쳐 그 파일의 모든 revision과 읽기 설정을 대상으로 한다. 두 범위를 함께 지정하거나 생략하면 `request`로 거절한다.

Editor 설정의 저장 및 복구에는 시계열 캐시 줄이 있다. 설정 화면을 열 때와 비운 뒤에만 `cache-info`를 읽어 사용량과 상한을 1000 단위로 보이고, [비우기]는 확인 없이 `{"all":true}`로 비운 뒤 건너뛴 항목이 있으면 그 수를 알린다. 읽기에 실패하면 그 줄 안에만 상태를 보인다.

원본 경로·revision·읽기 설정 한 조합을 한 항목으로 센다. 변환 중인 항목과 중단된 조각도 포함하며 크기는 완성 목록, Parquet 조각과 변환 중간 파일의 바이트 합계다. Host는 `timeseries` 바로 아래 원본별 폴더에서 엔진의 파일 이름 형식에 맞는 일반 파일만 지운다. 링크를 따라가지 않으며 원본과 `extensions`는 건드리지 않는다. 지운 뒤 다시 조회하면 원본에서 변환한다.

기본 상한은 10 GiB다. Host 시작 시 환경 변수 `LITZIO_TIMESERIES_CACHE_BYTES`로 양의 안전한 정수 바이트 값을 지정할 수 있다. 잘못된 값에는 기본값을 쓴다. Host는 변환 완료와 완성본을 읽을 때마다 완성 목록의 수정 시각을 갱신한다. 캐시 조회는 이 시각을 바꾸지 않는다.

Host 시작과 새 변환 완료 시 상한을 넘으면 완성 목록이 없는 항목부터, 이어 마지막 사용 시각이 오래된 순으로 지운다. 방금 완성한 항목(시작 시 가장 최근 항목)은 혼자 상한을 넘더라도 남긴다. 자동 정리와 수동 비우기 모두 해당 Host에서 변환하거나 읽는 중인 항목을 건너뛴다. 자동 정리는 읽기가 끝날 때에도 건너뛴 항목이 있으면 상한을 다시 확인한다.

### 네트워크 없는 첫 조회

CSV 변환과 두 질의는 Node용 DuckDB에 정적으로 연결된 Parquet을 사용한다. Host는 인스턴스를 만들 때 확장 자동 설치와 자동 로드를 모두 끄고 확장 경로를 Host 데이터의 `timeseries/extensions`로 지정한다. 내장 확장이 등록된 뒤 연결에서 `SET parquet_metadata_cache = true`를 실행한다. 인스턴스 생성 옵션으로 이 값을 전달하면 내장 확장이 등록되기 전에 확장 저장소를 조회할 수 있다.

빈 확장 경로에서 첫 변환·보기·측정이 성공해야 한다. `duckdb_extensions()`에서 parquet의 installed와 loaded는 true, install_mode는 `STATICALLY_LINKED`다. 사용자 홈의 DuckDB 확장 파일이나 외부 저장소 연결은 필요하지 않다.
