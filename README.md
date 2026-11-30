# Operational Data Map

Operational Data Map은 배포나 장애 전후의 두 기간을 비교해 **먼저 조사할 서비스와 호스트를 찾는 Dynatrace 앱**입니다. 여러 서비스가 동시에 변했을 때 운영팀과 SRE가 어디부터 살펴볼지 정하는 데 사용합니다.

## 주요 기능

- **배포 전후 비교**에서 서비스의 p95 응답 시간, 실패율, 요청 수와 연결 호스트의 CPU·메모리 사용률을 확인합니다.
- **히트맵과 순위표**에서 개선·악화 여부를 확인합니다. 조사 우선순위는 지표 변화 외에도 트래픽 영향과 악화 지속 시간을 반영합니다.
- **구간 조사**에서는 추천 버튼이나 그래프 드래그로 이상 구간을 고릅니다. 실데이터에서 두 기간의 같은 경과 구간을 엔드포인트별로 비교하고 대표 트레이스를 열 수 있습니다.

앱은 실데이터로 시작합니다. **예시 보기**에서 샘플로 비교를 체험할 수 있고, 필요할 때 선택한 서비스의 비교 결과를 PDF로 저장할 수 있습니다.

<details>
<summary>개발 및 검증 참고</summary>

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

VS Code에서 디버깅하려면 `DYNATRACE_ENVIRONMENT_URL` 환경 변수에 대상 환경의 기본 URL을 설정한 뒤 VS Code를 시작합니다.

대상 환경과 앱 설치 권한을 확인한 뒤 아래 명령으로 배포합니다. `app.config.json`의 기본 URL은 Toolkit 스키마를 충족하기 위한 자리표시자입니다. 환경은 명령행에서 선택합니다.

```powershell
npm run deploy -- --environment-url "$tenantUrl"
```

앱의 읽기 범위는 `storage:metrics:read`, `storage:smartscape:read`, `storage:events:read`, `storage:buckets:read`, `storage:spans:read`입니다. `storage:smartscape:read`는 서비스 검색과 연결 호스트 확인에, `storage:spans:read`는 대표 트레이스 검색에 필요합니다. 사용자 IAM 정책에서도 해당 버킷과 데이터에 접근할 수 있어야 합니다. [Grail 권한](https://docs.dynatrace.com/docs/platform/grail/organize-data/assign-permissions-in-grail)

## 운영 흐름

1. 최근 24시간과 직전 24시간을 기본 비교합니다. 6시간, 7일 또는 길이가 같고 겹치지 않는 사용자 지정 기간을 선택할 수 있습니다. 7일 프리셋은 최근 15분 경계에서 끝납니다. 사용자 지정 기간은 1시간에서 7일 사이이며 두 기간의 시작과 끝이 동일한 UTC 버킷 간격에 맞아야 합니다. 긴 기간을 설정할 때는 15분 단위 경계를 사용하면 됩니다.
2. **전체 보기**는 기간별 서비스와 호스트를 각각 최대 500개 조회하며, 화면에 이 제한을 표시합니다. **배포 대상 서비스** 메뉴에서 서비스 이름 또는 ID를 입력하면 두 기간의 Smartscape를 검색하므로 최초 결과에 없던 서비스도 선택할 수 있습니다. 선택한 서비스와 두 기간 중 한 번이라도 연결된 호스트의 지표를 양쪽 기간에 별도로 조회합니다. **전체 보기**를 눌러 선택을 해제합니다.
3. 상단 요약 카드는 현재 범위의 히트맵과 순위표를 함께 필터링합니다. **분석 대상**으로 결과 필터를 초기화합니다. 이름이 같은 서비스에는 짧은 엔티티 ID가 표시됩니다.
4. **기준 설정**에서 악화·개선 기준, 높은 사용률, 트래픽 변화, 최소 요청량과 수집률을 조정합니다. 설정은 현재 브라우저에 저장되며 이미 조회한 지표에 적용됩니다.
5. 상세 화면에서 두 기간의 날짜, 지표와 변화량을 확인합니다. 그래프 가로축은 각 기간 시작부터 경과한 시간입니다. 실데이터의 서비스 상세에서 **p95 급등 구간 비교**, **실패 증가 구간 비교** 또는 그래프 드래그로 구간을 고릅니다. 그래프 바로 아래에서 두 기간의 같은 경과 구간에 대해 엔드포인트별 요청 수, 실패 건수, p95를 비교합니다. 행의 **트레이스 찾기**로 대표 트레이스를 엽니다. 전체 기간에서 변화가 큰 요청은 **대표 트레이스 검색**으로 확인합니다.
6. **새로고침**으로 현재 범위의 쿼리를 다시 실행합니다. 프리셋은 새 조회 시점으로 이동하고, 사용자 지정 기간은 선택한 경계를 유지합니다.
7. **배포 대상 서비스**를 한 개 이상 선택하고 비교 결과가 나오면 **PDF 다운로드**를 누릅니다. 두 기간과 서비스별 판정 요약, p95 응답 시간·실패율·요청 수의 비교표와 추이 차트를 한 파일로 받습니다.

## 데이터와 점수

| 엔티티 | 집계 |
| --- | --- |
| 서비스 | `dt.service.request.response_time`의 기간 전체 p95를 µs에서 ms로 변환. `dt.service.request.count` 합계 및 `dt.service.request.failure_count` 합계. 실패율은 실패 건수 ÷ 요청 건수 × 100. |
| 호스트 | `dt.host.cpu.usage`와 `dt.host.memory.usage`의 기간 전체 평균 및 최댓값. 높은 사용률은 비교 기간의 평균 CPU 또는 메모리 사용률과 수집률로 판단합니다. |
| Davis 문제 | 상단에서 각 기간에 새로 시작한 문제를 집계합니다. 순위표에서는 비교 기간에 겹친 문제를 영향 대상 및 근본 원인 대상과 연결합니다. |

두 기간의 양쪽 경계에 맞고 Grail의 버킷 수 제한을 충족하는 UTC 버킷 간격을 사용합니다. 커버리지는 값이 들어 있는 버킷이 기간에서 차지하는 비율입니다. Grail이 성공 요청의 0건 실패 데이터 포인트를 생략하므로 요청이 관측된 버킷에서만 해당 실패 수를 0으로 해석합니다. 요청 자체가 없는 버킷은 누락 상태를 유지합니다. [Grail 내장 지표](https://docs.dynatrace.com/docs/analyze-explore-automate/metrics/built-in-metrics-on-grail) · [DQL 지표 명령](https://docs.dynatrace.com/docs/platform/grail/dynatrace-query-language/commands/metric-commands)

전체 보기는 기간당 서비스 최대 500개를 요청 수 순으로, 호스트 최대 500개를 평균 CPU와 평균 메모리 중 높은 값 순으로 조회합니다. 선택 범위는 대상 ID를 지표 집계에 적용하고 응답 크기를 관리하기 위해 나눠 조회합니다. 서비스 검색은 기간마다 최대 100건, 연결 호스트 확인은 기간마다 최대 10,000건을 읽습니다. 서비스 검색 결과가 제한되면 더 구체적인 이름이나 ID로 좁힐 수 있습니다. [Smartscape 서비스](https://docs.dynatrace.com/docs/semantic-dictionary/model/smartscape/core#service)

Davis 문제는 기간당 최대 500개를 읽고 갱신 시각과 시작 시각 차이를 고려해 조회 범위에 전후 최대 6시간을 더합니다. 결과 제한, Grail 경고, 권한 및 쿼리 오류는 화면에 표시됩니다. 문제 건수에 붙은 `+`는 집계가 부분 결과임을 뜻합니다. 결과 화면의 필터, 정렬과 상세 그래프는 조회한 스냅샷을 사용합니다. [Davis 데이터 모델](https://docs.dynatrace.com/docs/semantic-dictionary/model/davis)

기본 기준에 따라 서비스는 양쪽 기간에 100건 이상의 요청과 50% 이상의 요청 커버리지가 필요합니다. 점수에 사용하는 지표도 각 기간에서 50% 이상의 커버리지가 필요합니다. 높은 사용률의 기본 기준은 80%, 트래픽 변화의 기본 기준은 25%입니다. [기본 설정](ui/app/analysis/scoringConfig.ts)

| 신호 | 악화 기준 | 기준점 | 상한 |
| --- | ---: | ---: | ---: |
| p95 응답시간 | +15% | 15 | 45 |
| 실패율 | +0.5%p | 20 | 55 |
| 평균 CPU | +10%p | 22 | 70 |
| 최대 CPU | +15%p | 12 | 45 |
| 평균 메모리 | +10%p | 22 | 70 |

기준에 도달한 신호는 `min(상한, 기준점 × 악화폭 / 기준)`에 두 기간 중 낮은 커버리지를 곱하고 반올림합니다. 유효한 악화 신호에는 최소 1점을 부여합니다. 호스트는 평균 CPU, 최대 CPU, 평균 메모리 중 가장 높은 점수 하나를 사용합니다. 비교 기간에 겹치는 관련 문제가 있고 해당 기간의 문제 조회가 완료되면 25점을 가산합니다. 표시 점수의 상한은 100점이며, 상한에 도달한 대상의 순서는 적용 전 점수로 구분합니다. 75점 이상은 긴급, 50점 이상은 높음, 20점 이상은 보통, 그 아래는 낮음입니다. 필요한 지표가 부족하고 악화가 확인되지 않으면 **데이터 부족**으로 표시합니다.

서비스 가점과 집계 근거는 순위표의 점수 설명에서 확인할 수 있습니다.

- **p95 악화의 트래픽 영향**은 비교 기간 요청 수를 24시간으로 환산합니다. 1천 · 1만 · 10만 건부터 각각 5 · 12 · 20점입니다.
- **실패율 악화의 추가 실패**는 비교 기간 요청 수에 실패율 증가폭을 곱해 추정합니다. 10 · 100 · 1천 건부터 각각 5 · 12 · 20점입니다. 두 영향 가점이 계산되면 그중 큰 점수 하나를 더합니다.
- **악화 지속**은 양쪽 기간에 값이 있고 p95 또는 실패율이 기준을 충족한 연속 집계 구간으로 계산합니다. 두 개 이상 이어진 구간 중 가장 긴 시간을 사용하며 15 · 30 · 60분부터 각각 3 · 6 · 10점입니다.

## 검증

GitHub Actions는 PR과 `main` 푸시에서 Node.js 24로 `npm ci`, 타입 검사, 린트, 테스트와 빌드를 실행합니다. 로컬 테스트는 기준값 0과 누락, 변화량, 수집률, 점수, 기간 경계 및 응답 디코딩을 검사합니다. 모의 Grail 응답으로 전체 보기 밖의 서비스 검색, 두 기간의 연결 호스트 합집합, 불완전한 토폴로지 응답도 검사합니다. [CI 워크플로](.github/workflows/checks.yml)

인증된 dtctl 컨텍스트가 준비된 환경에서 생성된 DQL의 문법을 확인할 수 있습니다. 실제 실행은 AppShell의 **실데이터** 화면에서 서비스와 호스트 지표, 관련 문제 건수 및 상세 그래프를 확인합니다.

```powershell
$service = node --input-type=module -e "import { metricsQuery } from './ui/app/data/queries.ts'; console.log(metricsQuery('Service', 60));"
$hostQuery = node --input-type=module -e "import { metricsQuery } from './ui/app/data/queries.ts'; console.log(metricsQuery('Host', 60));"
$catalog = node --input-type=module -e "import { serviceSearchQuery } from './ui/app/data/queries.ts'; console.log(serviceSearchQuery('checkout'));"
$topology = node --input-type=module -e "import { serviceHostsQuery } from './ui/app/data/queries.ts'; console.log(serviceHostsQuery(['SERVICE-0000000000000001']));"
$scoped = node --input-type=module -e "import { metricsQuery } from './ui/app/data/queries.ts'; console.log(metricsQuery('Service', 60, ['SERVICE-0000000000000001']));"
$problems = node --input-type=module -e "import { problemsQuery } from './ui/app/data/queries.ts'; import { presetComparison } from './ui/app/analysis/periods.ts'; console.log(problemsQuery(presetComparison(24).current));"
$service | dtctl verify query -f -
$hostQuery | dtctl verify query -f -
$catalog | dtctl verify query -f -
$topology | dtctl verify query -f -
$scoped | dtctl verify query -f -
$problems | dtctl verify query -f -
```

실데이터 확인 시 다음 시나리오를 점검합니다.

- 전체 보기에 500개 제한이 표시되는지 확인합니다. 최초 목록에 없는 서비스 ID를 검색해서 선택하고, 서비스와 연결 호스트의 지표가 비교되는지 확인합니다.
- **전체 보기**로 돌아가 조회 범위가 복원되는지 확인합니다. 지표가 끊긴 구간의 그래프 공백과 요청이 있고 실패가 없는 구간의 실패율도 확인합니다.
- 서비스 상세에서 **대표 트레이스 검색**을 실행하고, 권한이 있는 계정에서 트레이스 링크가 열리는지 확인합니다.
- 서비스 상세 그래프에서 구간을 드래그해 기준 기간과 비교 기간에 같은 경과 시간이 적용되는지 확인합니다. 요청 수, 실패 건수, p95를 확인하고, 행의 **트레이스 찾기**로 선택한 구간의 대표 트레이스를 엽니다.

## 코드 구조

- `ui/app/pages` 및 `ui/app/components`는 Strato 화면과 조작을 담당합니다.
- `ui/app/data`는 DQL 생성, SDK 실행 및 폴링, 응답 디코딩, 스냅샷 및 데모 입력을 담당합니다.
- `ui/app/analysis`는 비교 기간, 타입, 변화 계산, 우선순위 규칙 및 단위 테스트를 포함합니다.

</details>
