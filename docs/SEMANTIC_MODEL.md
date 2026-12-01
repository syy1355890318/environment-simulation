# Morningside Robots — semantic model

**Spatial idea.** Delivery robots share four real blocks of Morningside Heights, Manhattan (Broadway to Amsterdam Avenue, West 110th to West 114th Street). They know addresses but not the streets: they have to find their way with limited sight and their own memory. An environment designer changes the street (depot, charger, robot lanes, mid-block crossings) and watches how the robots do.

Live: <https://syy1355890318.github.io/environment-simulation/morningside/>
Code: `dist/morningside/js/` · data preparation: `scripts/prepare-morningside.mjs` · tests: `tests/morningside/`

## 1. Environment

| Property | Choice | Where |
|---|---|---|
| Physical or abstract | **Physical.** Real footprints, roof heights, sidewalks, roadbeds, street trees and permits | `data/morningside/`, `world.js` |
| Observability | **Partial.** Each robot senses 10 m by day and 6 m at night, and buildings block sight | `perception.js` |
| Agents | **Multi-agent.** 2–10 robots share the sidewalks and steer around each other | `sim.js`, `agent.js` |
| Dynamics | **Static ground, dynamic occupants.** The ground is fixed for a run by the design, date and hour. Robots move. | `world.js` |
| Determinism | **Deterministic.** The same design, time and seed give the same run. Seeds vary task order and starting headings. | `sim.js` (`mulberry`) |

### Entities

```
Base (real, fixed)
├─ Grid          277 × 325 cells, 1 m each; rotated 28.9° so streets run along x and avenues along z
├─ Building ×96  outline, roof height (m), ground elevation (m), BIN, frontage cells
├─ Sidewalk      walkable cells
├─ Roadbed       blocked to robots; does not block sight
├─ Crossing ×22  crosswalks at the corners; walkable
├─ Tree ×164     2015 census trunk positions; obstacles
├─ Street ×5     W 110th … W 114th (z position)
├─ Avenue ×2     Broadway, Amsterdam Ave (x position)
└─ Work ×232     DOB permit: building, type (shed, scaffold, fence), active from–to

Design (chosen by the designer)
├─ Depot         point on a sidewalk
├─ Charger       point on a sidewalk
├─ Lane ≤3       block, side, center, length (30–70 m) of sidewalk
└─ Midblock ≤2   street, x: a 3 m crossing across a long block

When (chosen by the user)
├─ Date          2018-01-01 … 2026-12-31
└─ Hour          05:00 … 22:00, New York time

World = Base + Design + When: what is true in that environment
├─ Cell type     FREE · OBSTACLE · SLOW · FAST · SHADE
├─ Opaque        buildings
├─ Sun           elevation and azimuth (NOAA solar position)
├─ Vision        10 m by day, 6 m at night
└─ Place         Depot · Charger · Checkpoint ×4 · Door ×10
```

### Obstacles, hindrances and affordances

| Kind | Cells | Effect on speed | Effect on energy | Source |
|---|---|---|---|---|
| Obstacle | Building, roadbed, yard, tree | Blocked | — | NYC footprints, planimetrics, tree census |
| **Hindrance** — sidewalk shed or scaffold | Frontage of a building with an active permit | × 0.45 | × 2 | NYC DOB NOW permits, by date |
| **Affordance** — robot lane | Painted sidewalk strip | × 1.6 | × 0.8 | Design |
| **Affordance** — shade | Sidewalk a building shadows, when the sun is above 30° | × 1 | × 0.6 | Building heights and sun position, by date and hour |
| Affordance — mid-block crossing | 3 m across a cross street | Opens a shortcut | — | Design |

## 2. Location: two frames, plus each agent's own

| Frame | Coordinates | Example |
|---|---|---|
| **Geographic** | Latitude, longitude (WGS84), fitted to the surveyed corners | 40.805694° N, 73.964599° W |
| **Street address** | Sidewalk face, then meters from the corner | W 113th St, south side · 74 m east of Broadway |
| Agent's own | Offset from the nearest landmark the agent remembers | 12 m east, 5 m north of Tom's Restaurant |

The simulation itself runs in local grid meters (x along the streets, z along the avenues). `frames.js` converts between the frames. Select a robot, or use Measure, to see all three.

## 3. Distance: three metrics

| Metric | Definition | Used for |
|---|---|---|
| **Straight line** | Euclidean, √(Δx² + Δz²) | Arrival radius, sight range |
| **Along the grid** | Manhattan, \|Δx\| + \|Δz\| | An agent's guess of the distance to an address it has not seen |
| **Walking** | Shortest route on walkable cells (A*, 8-connected) | True distance; what the agent actually walks |

Measure (Simulate tab) shows all three between any two points. For example, from W 113th St to W 111th St they are 202 m, 284 m and 394 m.

## 4. Agents

| | Courier | Scout |
|---|---|---|
| Goal | Carry a parcel from the depot to a door, then return | Survey all 4 checkpoints, then report to the depot |
| Knows at start | Door and charger addresses, nothing of the ground | Checkpoint addresses, nothing of the ground |
| Speed | 1.6 m/s | 1.3 m/s |
| Battery | 600 units; seeks the charger below 30% | — |
| Planning cost | Time and battery: shade 0.8, shed 2.6, lane 0.6 | Time: shed 2.2, lane 0.62 |
| **Performance** | Parcels per robot-hour; battery per parcel | Checkpoints per robot-hour; time of later rounds against the first |

**Each step:** *sense* (all-round camera, range-limited and occluded) → *remember* (cell types into memory) → *mark landmarks* → *plan* → *steer* (keep right, slow behind others) → *move* (physics checks the body fits).

**Memory.** Each robot has its own grid memory (unknown, free, obstacle, slow, fast or shade per cell). Robots do not share memory. The Shared layer shows only where their separate memories overlap.

**Landmarks.** A robot leaves a landmark when it sees a place (depot, charger, checkpoint, door) or a patch of slow or fast ground. Landmarks store the shortest distance actually walked between them. Later decisions use them: the robot goes straight to a remembered place, and chooses among targets by walked distance rather than a guess. With *Landmarks* off, everything except raw cells is forgotten after each trip.

**Planning ahead.** When the goal is a remembered landmark, the robot plans with A* over its own memory (it never sees the true map). When the goal is an address it has not yet seen, it explores toward it: it picks the frontier cell that minimizes the known path cost plus 3 × the Manhattan distance to the address. The robot replans every 1.5 s, and whenever it finds a new place.

## 5. Environment designer

**Variation.** One or two random changes to a parent design: move the depot or the charger, paint, shift or remove a lane, or open or close a mid-block crossing. The budget is 3 lanes and 2 mid-block crossings. A variation is kept only if every place stays reachable.

**Evaluation.** 6 robots (4 couriers, 2 scouts), 900 simulated seconds, seeds 1 and 2, at the chosen date and hour.

**Score**, where the baseline design at the same time scores 100:

```
score = 100 × ( 0.4 × parcels/h ÷ baseline
              + 0.2 × baseline battery per parcel ÷ battery per parcel
              + 0.4 × checkpoints/h ÷ baseline )
```

| Mode | Flow |
|---|---|
| **Manual** (Design tab) | Run A and B side by side → Choose A or Choose B → two new variations of the choice → repeat. The lineage keeps each generation's choice and score. |
| **Automated** (Evolve tab) | Set the number of epochs and the variations per epoch. Each epoch scores that many variations of the best design so far and keeps any that does better. The chart plots every environment evaluated as a dot and the best so far as a line. |
| **Gallery** | Notable environments, each run once (15 simulated minutes, six robots) and shown with the resulting agent behavior: traffic Heat or every robot's Paths, plus measured parcels per robot-hour, battery per parcel and checkpoints per robot-hour. |

## 6. Real-world data: 3D + time

| Dimension | Data |
|---|---|
| x, z | NYC building footprints, planimetric sidewalks and roadbeds, 2015 street tree census, in UTM 18N meters rotated onto the Manhattan grid |
| y | Recorded roof height of each building (`HEIGHT_ROOF`, ft × 0.3048). It casts the shade and sets each building's tone on the map: taller is lighter. Click a building to read its height. |
| Time (date) | DOB NOW approved permits for sidewalk sheds, supported scaffolds and construction fences on these 96 buildings, 2018–2026. Each is active only between its issue and expiry dates. For example, 20 buildings had one on 1 June 2022, but only 10 on 1 June 2025. |
| Time (hour) | Sun position for the date and hour; building shadows cast from the real heights give shade (an affordance), and night shortens sight |

Sources: NYC OTI Building Footprints; NYC Planimetric Sidewalks (52n9-sdep) and Roadbeds (i36f-5ih7); 2015 Street Tree Census (uvpi-gqnh); DOB NOW: Build – Approved Permits (rbx6-tga4). The bounded extract and its provenance come from the group's earlier Morningside pipeline. Checkpoint positions come from street addresses and are approximate. Door positions are a sample of real buildings; the deliveries themselves are synthetic.
