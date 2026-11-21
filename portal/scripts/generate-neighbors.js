const fs = require('fs');
const path = require('path');

const metricsDir = path.join(__dirname, '..', 'public', 'data', 'metrics');
const geoDir = path.join(__dirname, '..', 'public', 'data', 'boundaries', 'districts');
const outputPath = path.join(__dirname, '..', 'public', 'data', 'district-neighbors.json');

// 1. Load all metrics districts
const allMetrics = [];
for (const file of fs.readdirSync(metricsDir)) {
  if (!file.endsWith('.json')) continue;
  const list = JSON.parse(fs.readFileSync(path.join(metricsDir, file), 'utf8'));
  for (const d of list) {
    allMetrics.push(d);
  }
}

const DISTRICT_ALIASES = {
  'ahmadabad': 'ahmedabad',
  'banas kantha': 'banaskantha',
  'chota udaipur': 'chhota udaipur',
  'dohad': 'dahod',
  'devbhumi dwarka': 'devbhoomi dwarka',
  'kachchh': 'kutch',
  'sabar kantha': 'sabarkantha',
  'the dangs': 'dang',
  'mahesana': 'mehsana',
  'panch mahals': 'panchmahal',
};

function slug(s) {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getCoordsAndBBox(geom) {
  const pts = new Set();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  function recurse(arr) {
    if (typeof arr[0] === 'number') {
      const x = arr[0];
      const y = arr[1];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      pts.add(x.toFixed(3) + ',' + y.toFixed(3));
    } else {
      for (const item of arr) recurse(item);
    }
  }
  recurse(geom.coordinates);
  return { pts, bbox: [minX, minY, maxX, maxY] };
}

// 2. Load all GeoJSON features
const geoList = [];
for (const file of fs.readdirSync(geoDir)) {
  if (!file.endsWith('.geojson') || file.includes('-state')) continue;
  const stateCode = file.replace('.geojson', '');
  const data = JSON.parse(fs.readFileSync(path.join(geoDir, file), 'utf8'));
  for (const f of data.features) {
    const rawName = f.properties.dtname || f.properties.DISTRICT || f.properties.NAME || '';
    const rawLower = rawName.toLowerCase();
    const alias = DISTRICT_ALIASES[rawLower] || rawLower;
    
    let match = allMetrics.find(m => m.state_code.toUpperCase() === stateCode.toUpperCase() && slug(m.district_name) === slug(alias));
    if (!match) {
      match = allMetrics.find(m => m.state_code.toUpperCase() === stateCode.toUpperCase() && (slug(m.district_name).includes(slug(alias)) || slug(alias).includes(slug(m.district_name))));
    }
    if (!match) {
      match = allMetrics.find(m => slug(m.district_name) === slug(alias));
    }

    if (match) {
      const { pts, bbox } = getCoordsAndBBox(f.geometry);
      geoList.push({
        id: match.district_id,
        name: match.district_name,
        state_code: match.state_code,
        state_name: match.state_name,
        pts,
        bbox,
      });
    }
  }
}

console.log('Matched features:', geoList.length);

// 3. Compute adjacency using bounding box pre-filter
const neighbors = {};
for (const g of geoList) {
  neighbors[g.id] = [];
}

for (let i = 0; i < geoList.length; i++) {
  const g1 = geoList[i];
  const b1 = g1.bbox;

  for (let j = i + 1; j < geoList.length; j++) {
    const g2 = geoList[j];
    if (g1.id === g2.id) continue;
    const b2 = g2.bbox;

    // BBox intersection check with slight epsilon
    const eps = 0.02; // approx 2km
    if (
      b1[0] - eps > b2[2] ||
      b1[2] + eps < b2[0] ||
      b1[1] - eps > b2[3] ||
      b1[3] + eps < b2[1]
    ) {
      continue;
    }

    // Check shared vertices
    let shared = 0;
    for (const pt of g1.pts) {
      if (g2.pts.has(pt)) {
        shared++;
        if (shared >= 2) break;
      }
    }

    if (shared >= 2) {
      neighbors[g1.id].push({
        id: g2.id,
        name: g2.name,
        state_code: g2.state_code,
        state_name: g2.state_name,
      });
      neighbors[g2.id].push({
        id: g1.id,
        name: g1.name,
        state_code: g1.state_code,
        state_name: g1.state_name,
      });
    }
  }
}

// Fallback for isolated or non-touching islands: same-state nearest or same-state districts
for (const d of allMetrics) {
  if (!neighbors[d.district_id] || neighbors[d.district_id].length === 0) {
    const sameState = allMetrics
      .filter(m => m.state_code === d.state_code && m.district_id !== d.district_id)
      .slice(0, 4)
      .map(m => ({
        id: m.district_id,
        name: m.district_name,
        state_code: m.state_code,
        state_name: m.state_name
      }));
    neighbors[d.district_id] = sameState;
  }
}

fs.writeFileSync(outputPath, JSON.stringify(neighbors, null, 2), 'utf8');
console.log('Saved district-neighbors.json with', Object.keys(neighbors).length, 'districts.');
console.log('Sample Ahmedabad:', neighbors['GJ-Ahmedabad']);
console.log('Sample Varanasi:', neighbors['UP-Varanasi']);
