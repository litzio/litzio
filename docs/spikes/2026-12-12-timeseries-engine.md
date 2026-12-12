# 대용량 시계열 데이터 엔진 스파이크

- Status: Historical
- Scope: Windows 한 대에서 합성 CSV의 열기·보기·구간 측정을 검증한 실험.

## 목적

수 GB 시계열 CSV를 기존 DuckDB와 Parquet에 올렸을 때 첫 보기와 반복 조회가 얼마나 걸리는지 확인한다. 저장된 다단계 요약이 조회 비용을 줄이는 구간을 찾는다.

## 무엇을 만들었나

씨앗이 고정된 합성 자료 생성기, Node.js에서 DuckDB를 호출하는 측정기, 정수 시간축의 M4 보기와 원본 구간 측정을 만들었다. CSV 직접 조회(V1), 시간순 Parquet(V2), Parquet과 다단계 요약(V3)을 비교했다. W는 약 450열, 10 Hz의 넓은 시험 로그 모양(합성)이다. N은 1 µs 간격의 합성 파형이다.

## 결과·관찰

- W-10G(9.95 GB)의 첫 보기 중앙값은 V1 14.2초, V2 173.8초, V3 395.3초였다. 변환 172.8초와 요약 218.6초가 V3의 대부분을 차지했다. 변환본을 새 프로세스에서 다시 열면 V2 630 ms, V3 843 ms였다.
- 기본 설정에서 1/100,000 확대의 V3 중앙값은 W-1G 24.6 ms에서 W-10G 139.0 ms, N-1G 20.0 ms에서 N-8G 92.8 ms로 늘었다. N-8G(7.02 GB)의 따뜻한 전체 보기에서 V2 2.94초를 V3 2.17초로 줄였으나, 1/10 확대에서는 V2 400 ms, V3 657 ms였다.
- N-8G 전체 구간 통계는 V3에서 원본 1,106 ms, 요약 64.5 ms였다. 원본과 요약의 RMS 최대 절대 차이는 약 2.1×10⁻¹³이었다. V2·V3는 N-8G에 심은 한 표본 아날로그 스파이크를 확대 단계마다 18/18개 보존했고 빈 픽셀 열 20개도 구별했다. 전체 보기에서 정확한 시각과 값이 남은 디지털 펄스는 0/6개였다.
- W-10G V2의 메타데이터 캐시를 켜면 1/100,000 확대 p95가 165.5 ms에서 22.4 ms로, 1/10 확대 p95가 208.1 ms에서 54.1 ms로 줄었다. N-1G는 첫 조각을 411 ms에 읽었고 쓰기 전체는 3.31초에 끝났다. 첫 조각의 시간 범위에는 다른 조각에 쓰인 행이 섞여 있었다.
- 운영체제 파일 캐시를 비우지 않았다. 합성 자료 외 입력, 실제 앱의 화면과 상호작용, 여러 장비에서의 재현은 시험 범위 밖이었다.

## 현재 결정과 어긋나는 점

없음.

## 결론/후속

**미정.** 첫 열기에서 부분 보기와 전체 보기의 허용 지연, 확대 지연 목표, 픽셀 폭보다 좁은 펄스의 표시 계약을 정하면 채택 범위를 판단할 수 있다.

[후속 뷰어 실험](2026-12-12-timeseries-viewer.md)에서 V2와 메타데이터 캐시를 사용해 실제 화면의 확대·이동과 구간 측정을 확인했다.

## 코드 위치

- 태그 [`spike/2026-12-12-timeseries-engine`](https://github.com/litzio/litzio/tree/refs/tags/spike/2026-12-12-timeseries-engine)
- 브랜치 [`spike/timeseries-engine`](https://github.com/litzio/litzio/tree/refs/heads/spike/timeseries-engine)
- 마지막 커밋 [`bef4673e63835f2ee5ccba87baccd4306882fbaf`](https://github.com/litzio/litzio/commit/bef4673e63835f2ee5ccba87baccd4306882fbaf)
- [실행 방법, 전체 결과 표, 측정의 한계](https://github.com/litzio/litzio/blob/refs/tags/spike/2026-12-12-timeseries-engine/spikes/timeseries-engine/SPIKE.md)

## 스크린샷

없음.
