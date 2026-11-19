# Operational Data Map

Dynatrace AppEngine에서 기준 기간과 비교 기간의 서비스 및 호스트 지표를 비교합니다. 기본 화면은 Grail 실데이터를 조회합니다. **예시 보기**로 전환하면 예시 데이터도 같은 분석 로직을 거칩니다.

## 실행과 배포

Node.js 24와 Grail 및 Smartscape가 활성화된 Dynatrace 환경이 필요합니다. App Toolkit과 SDK 버전은 잠금 파일에 고정되어 있습니다. [App Toolkit](https://developer.dynatrace.com/quickstart/app-toolkit/)

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

`$tenantUrl`에 대상 환경의 AppShell URL을 지정합니다. 아래 명령은 로컬 개발 서버를 시작하며, CLI가 표시하는 주소에서 AppShell을 통해 앱을 열 수 있습니다. 사용자의 Dynatrace 계정에 해당 환경에서 앱을 실행할 권한이 필요합니다.

```powershell
npm run start -- --environment-url "$tenantUrl" --no-open
```

대상 환경과 앱 설치 권한을 확인한 뒤 아래 명령으로 배포합니다. `app.config.json`의 기본 URL은 Toolkit 스키마를 충족하기 위한 자리표시자입니다. 환경은 명령행에서 선택합니다.

```powershell
npm run deploy -- --environment-url "$tenantUrl"
```

앱과 사용자에게 필요한 읽기 범위는 `storage:metrics:read`, `storage:smartscape:read`, `storage:events:read`, `storage:buckets:read`입니다. 사용자 IAM 정책에서 해당 버킷과 데이터에 접근할 수 있어야 합니다. [Grail 권한](https://docs.dynatrace.com/docs/platform/grail/organize-data/assign-permissions-in-grail)

## 운영 흐름

1. 최근 24시간과 직전 24시간을 기본 비교합니다. 6시간, 7일 또는 길이가 같고 겹치지 않는 사용자 지정 기간을 선택할 수 있습니다. 7일 프리셋은 최근 15분 경계에서 끝납니다. 사용자 지정 기간은 1시간에서 7일 사이이며 두 기간의 시작과 끝이 동일한 UTC 버킷 간격에 맞아야 합니다. 긴 기간을 설정할 때는 15분 단위 경계를 사용하면 됩니다.
2. 상단 요약 카드를 눌러 변화 히트맵과 순위표를 함께 필터링합니다. **분석 대상**을 누르면 전체 목록으로 돌아갑니다. 유형, 변화 방향, 우선순위, 이름 또는 ID로도 필터링할 수 있습니다. 이름이 같은 서비스에는 짧은 엔티티 ID가 표시됩니다.
3. 상세 화면에서 기준 기간과 비교 기간의 날짜, 선택한 지표의 값과 변화율을 확인합니다. 그래프의 가로축은 각 기간 시작부터 경과한 시간입니다.
4. **새로고침**는 쿼리를 다시 실행합니다. 사전 설정 기간은 새 조회 시점으로 이동하고, 사용자 지정 기간은 선택한 경계를 유지합니다.

## 데이터와 점수

| 엔티티 | 집계 |
| --- | --- |
| 서비스 | `dt.service.request.response_time`의 기간 전체 p95를 µs에서 ms로 변환. `dt.service.request.count` 합계 및 `dt.service.request.failure_count` 합계. 실패율은 실패 건수 ÷ 요청 건수 × 100. |
| 호스트 | `dt.host.cpu.usage`의 기간 전체 평균 및 최댓값. |
| Davis 문제 | `dt.davis.problems`의 고유 문제를 시작 시각으로 집계하고, Smartscape에서 영향받은 대상과 근본 원인 대상을 연결해 변화 순위에 관련 문제 건수를 표시합니다. |

지표 조회는 엔티티 유형과 기간별로 한 번씩 수행합니다. 두 기간의 양쪽 경계에 맞고 Grail의 버킷 수 제한을 충족하는 UTC 버킷 간격을 사용합니다. 커버리지는 값이 들어 있는 버킷이 기간에서 차지하는 비율입니다. Grail이 성공 요청의 0건 실패 데이터 포인트를 생략하므로 요청이 관측된 버킷에서만 해당 실패 수를 0으로 해석합니다. 요청 자체가 없는 버킷은 누락 상태를 유지합니다. [Grail 내장 지표](https://docs.dynatrace.com/docs/analyze-explore-automate/metrics/built-in-metrics-on-grail) · [DQL 지표 명령](https://docs.dynatrace.com/docs/platform/grail/dynatrace-query-language/commands/metric-commands)

대상은 두 기간 중 한 곳 이상에서 요청 또는 CPU 지표가 반환된 Smartscape 엔티티입니다. 기간당 서비스는 요청 수, 호스트는 평균 CPU 순으로 각각 최대 500개까지 가져옵니다. Davis 문제는 기간당 최대 500개를 읽고 갱신 시각과 시작 시각 차이를 고려해 조회 범위에 전후 최대 6시간을 더합니다. 결과 제한, Grail 경고, 권한 및 쿼리 오류는 화면에 표시됩니다. 문제 건수에 붙은 `+`는 집계가 부분 결과임을 뜻합니다. 검색, 정렬, 상세 화면은 조회한 스냅샷을 재사용합니다. [Davis 데이터 모델](https://docs.dynatrace.com/docs/semantic-dictionary/model/davis)

점수 설정은 [scoringConfig.ts](ui/app/analysis/scoringConfig.ts)에 있습니다. 서비스는 양쪽 기간에 100건 이상의 요청과 50% 이상의 요청 커버리지가 필요합니다. 점수에 사용하는 지표도 각 기간에서 50% 이상의 커버리지가 필요합니다.

| 신호 | 악화 기준 | 기준점 | 상한 |
| --- | ---: | ---: | ---: |
| p95 응답시간 | +15% | 15 | 45 |
| 실패율 | +0.5%p | 20 | 55 |
| 평균 CPU | +10%p | 22 | 70 |
| 최대 CPU | +15%p | 12 | 45 |

기준을 넘긴 신호는 `min(상한, 기준점 × 악화폭 / 기준)`에 두 기간 중 낮은 커버리지를 곱합니다. 호스트는 평균과 최대 중 높은 점수를 사용합니다. 비교 기간에 겹치는 관련 문제가 있고 해당 기간의 문제 조회가 완료되면 25점을 가산합니다. 합계는 100점 상한이며 75점 이상은 긴급, 50점 이상은 높음, 20점 이상은 보통, 그 아래는 낮음입니다. 필요한 지표가 부족하고 악화가 확인되지 않으면 **데이터 부족**으로 표시합니다. 이 점수는 앱 내부의 우선순위 산정에 사용됩니다.

## 검증

로컬 테스트는 기준값 0 및 null, 절대 및 상대 변화량, 실패율, 최소 요청량, 커버리지, 점수, 기간 길이와 경계, Grail 응답 디코딩 및 예시 시나리오를 검사합니다.

인증된 dtctl 컨텍스트가 준비된 환경에서 생성된 DQL의 문법을 확인할 수 있습니다. 실제 실행은 AppShell의 **실데이터** 화면에서 서비스와 호스트 지표, 관련 문제 건수 및 상세 그래프를 확인합니다.

```powershell
$service = node --input-type=module -e "import { metricsQuery } from './ui/app/data/queries.ts'; console.log(metricsQuery('Service', 60));"
$hostQuery = node --input-type=module -e "import { metricsQuery } from './ui/app/data/queries.ts'; console.log(metricsQuery('Host', 60));"
$problems = node --input-type=module -e "import { problemsQuery } from './ui/app/data/queries.ts'; import { presetComparison } from './ui/app/analysis/periods.ts'; console.log(problemsQuery(presetComparison(24).current));"
$service | dtctl verify query -f -
$hostQuery | dtctl verify query -f -
$problems | dtctl verify query -f -
```

실데이터 확인 시 요청 수가 있고 실패가 없는 구간의 실패율, 데이터가 끊긴 구간의 그래프 공백, 선택한 기간을 벗어난 문제을 함께 확인합니다. **예시 보기**는 응답시간 악화, 실패율 악화, CPU 상승, 성능 개선, 트래픽만 증가한 서비스, 기준값 누락 및 관련 문제를 재현합니다.

## 코드 구조

- `ui/app/pages` 및 `ui/app/components`는 Strato 화면과 조작을 담당합니다.
- `ui/app/data`는 DQL 생성, SDK 실행 및 폴링, 응답 디코딩, 스냅샷 및 데모 입력을 담당합니다.
- `ui/app/analysis`는 비교 기간, 타입, 변화 계산, 우선순위 규칙 및 단위 테스트를 포함합니다.
