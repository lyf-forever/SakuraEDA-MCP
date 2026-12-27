// 统一解析多段线/多边形几何：兼容旧版 getState_Line() 与新版 getState_Polygon() { polygon:[...] }
// 输出：[[x,y],...] 或 null
export function polyPointsExpr(varName) {
  return `(() => {
    const _p = ${varName};
    let _g = null;
    try { if (has(_p, 'getState_Polygon')) _g = _p.getState_Polygon(); } catch (e) {}
    if (!_g) { try { if (has(_p, 'getState_Line')) _g = _p.getState_Line(); } catch (e) {} }
    if (!_g) { try { if (has(_p, 'getState_Path')) _g = _p.getState_Path(); } catch (e) {} }
    let _arr = null;
    if (Array.isArray(_g)) _arr = _g;
    else if (_g && Array.isArray(_g.polygon)) _arr = _g.polygon;
    else if (_g && Array.isArray(_g.points)) _arr = _g.points;
    else if (_g && Array.isArray(_g.path)) _arr = _g.path;
    else if (_g && Array.isArray(_g.line)) _arr = _g.line;
    if (!_arr) return null;
    const _pts = [];
    for (let _i = 0; _i + 1 < _arr.length; _i++) {
      const _a = _arr[_i], _b = _arr[_i + 1];
      if (typeof _a === 'number' && typeof _b === 'number') { _pts.push([_a, _b]); _i++; }
      else if (typeof _a === 'string' && _b && typeof _b === 'object' && Number.isFinite(_b.x) && Number.isFinite(_b.y)) { _pts.push([_b.x, _b.y]); _i++; }
    }
    return _pts.length >= 2 ? _pts : null;
  })()`;
}
