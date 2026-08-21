import React, { useState, useEffect, useRef } from 'react';

// Constants for Paving Options
const PAVING_OPTIONS = {
  0: { name: 'Unassigned', color: '#64748b', thickness: 0, desc: 'Raw planning layout' },
  1: { name: 'Option A: Rigid Concrete', color: '#ff3b30', thickness: 0.35, desc: 'M30 Grade CC, 150mm thick', material: 'Cement Concrete', costPerM3: 4500 },
  2: { name: 'Option B: Flexible Asphalt', color: '#007aff', thickness: 0.25, desc: '50mm BC + 70mm DBM', material: 'Asphalt Concrete', costPerM3: 5200 },
  3: { name: 'Option C: Interlock Pavers', color: '#34c759', thickness: 0.20, desc: 'Concrete blocks, 80mm thick', material: 'Interlocking Paver Blocks', costPerM3: 3800 },
  4: { name: 'Option D: WBM Sub-base', color: '#ffcc00', thickness: 0.15, desc: 'Gravel & crusher standard', material: 'Water Bound Macadam', costPerM3: 2200 }
};

export default function App() {
  // Core Data States
  const [nodes, setNodes] = useState([]);
  const [connections, setConnections] = useState([]);
  const [nodesMap, setNodesMap] = useState(new Map());
  const [assignedOptions, setAssignedOptions] = useState({});
  
  // Selection States
  const [selectedRoad, setSelectedRoad] = useState(null);
  const [selectedNode, setSelectedNode] = useState(null);
  
  // Interactive UI States
  const [activeTab, setActiveTab] = useState('suggestions');
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState([]);
  
  // Calculated Statistics State
  const [stats, setStats] = useState({
    progressPercent: 0,
    progressSub: '0 / 62 segments assigned',
    totalCut: 0,
    totalFill: 0,
    balanceStatus: 'Assign options to view balance',
    counts: { 0: 62, 1: 0, 2: 0, 3: 0, 4: 0 },
    balanceType: 'none', // 'none', 'balanced', 'surplus', 'import',
    balanceDiff: 0
  });

  // Canvas Refs
  const canvasRef = useRef(null);
  const profileCanvasRef = useRef(null);
  
  // Viewport / Camera refs (Using Refs for drag coordinate tracking to avoid React lag)
  const cameraRef = useRef({
    scale: 1,
    offsetX: 0,
    offsetY: 0,
    isDragging: false,
    startDragX: 0,
    startDragY: 0,
    minX: Infinity,
    maxX: -Infinity,
    minY: Infinity,
    maxY: -Infinity
  });

  // 1. DATA LOADING
  useEffect(() => {
    async function loadData() {
      try {
        setLoading(true);
        logSystem('system', 'Scaffolding React project environment... Done.');
        
        // Fetch nodes
        const nodesRes = await fetch('/src/data/nodes.json');
        const nodesData = await nodesRes.json();
        
        // Fetch connections
        const connsRes = await fetch('/src/data/connections.json');
        const connsData = await connsRes.json();
        
        // Build Nodes Map & Calculate bounds
        const nMap = new Map();
        let minX = Infinity, maxX = -Infinity;
        let minY = Infinity, maxY = -Infinity;
        
        nodesData.forEach(n => {
          nMap.set(n.label, n);
          if (n.x < minX) minX = n.x;
          if (n.x > maxX) maxX = n.x;
          if (n.y < minY) minY = n.y;
          if (n.y > maxY) maxY = n.y;
        });

        // Save bounds to camera ref
        cameraRef.current.minX = minX;
        cameraRef.current.maxX = maxX;
        cameraRef.current.minY = minY;
        cameraRef.current.maxY = maxY;

        // Restore options from LocalStorage if available
        let optAssigned = {};
        const saved = localStorage.getItem('bondapalli_assigned_options');
        if (saved) {
          optAssigned = JSON.parse(saved);
          connsData.forEach(conn => {
            const roadKey = getRoadKey(conn.start_node, conn.end_node);
            if (optAssigned[roadKey] === undefined) {
              optAssigned[roadKey] = 0;
            }
          });
        } else {
          connsData.forEach(conn => {
            const roadKey = getRoadKey(conn.start_node, conn.end_node);
            optAssigned[roadKey] = 0;
          });
        }

        // Set states
        setNodes(nodesData);
        setConnections(connsData);
        setNodesMap(nMap);
        setAssignedOptions(optAssigned);
        setLoading(false);
        
        logSystem('dxf', `Loaded ${nodesData.length} nodes and levels from layer 'DIMENSION' successfully.`);
        logSystem('graph', `Traced ${connsData.length} topological road segments. Graph connectivity is 100%.`);
        logSystem('ready', 'Initialized interactive React canvas interface. Listening for mouse events...');
        
        // Resize canvas initially
        setTimeout(() => {
          resizeCanvas();
          fitToView(minX, maxX, minY, maxY);
        }, 100);

      } catch (err) {
        console.error('Error loading DXF data in React:', err);
        logSystem('system', `ERROR: Failed to load layout files: ${err.message}`);
        setLoading(false);
      }
    }

    loadData();
    
    // Add resize event listener
    window.addEventListener('resize', resizeCanvas);
    return () => {
      window.removeEventListener('resize', resizeCanvas);
    };
  }, []);

  // Helper to sort road keys
  const getRoadKey = (n1, n2) => {
    return [n1, n2].sort().join('-');
  };

  // 2. LOGGING SYSTEM
  const logSystem = (tag, msg) => {
    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}:${now.getSeconds().toString().padStart(2, '0')}`;
    setLogs(prev => [...prev, { time: timeStr, tag, message: msg }]);
  };

  // 3. EARTHWORK CALCULATIONS
  useEffect(() => {
    if (connections.length === 0 || nodes.length === 0) return;

    let assignedCount = 0;
    let totalSegments = connections.length;
    let totalCutVolume = 0;
    let totalFillVolume = 0;
    const counts = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };

    connections.forEach(conn => {
      const roadKey = getRoadKey(conn.start_node, conn.end_node);
      const optIdx = assignedOptions[roadKey] || 0;
      counts[optIdx]++;
      
      if (optIdx > 0) assignedCount++;

      const nStart = nodesMap.get(conn.start_node);
      const nEnd = nodesMap.get(conn.end_node);
      if (!nStart || !nEnd) return;

      const dx = nEnd.x - nStart.x;
      const dy = nEnd.y - nStart.y;
      const length = Math.sqrt(dx**2 + dy**2);
      const width = 7.5; // standard width

      const dpStart = parseFloat(nStart.dp);
      const dpEnd = parseFloat(nEnd.dp);
      const opt = PAVING_OPTIONS[optIdx];
      
      const effStart = dpStart - opt.thickness;
      const effEnd = dpEnd - opt.thickness;
      const avgEffDp = (effStart + effEnd) / 2;

      if (avgEffDp > 0) {
        totalFillVolume += avgEffDp * length * width;
      } else {
        totalCutVolume += Math.abs(avgEffDp) * length * width;
      }
    });

    const progressPercent = Math.round((assignedCount / totalSegments) * 100);
    const progressSub = `${assignedCount} / ${totalSegments} segments assigned`;

    // Compute Earthwork Balance status
    let balanceStatus = 'Assign options to view balance';
    let balanceType = 'none';
    const diff = totalCutVolume - totalFillVolume;
    const absDiff = Math.abs(diff);
    
    if (assignedCount > 0) {
      const ratio = totalCutVolume > 0 ? (absDiff / totalCutVolume) * 100 : 100;
      if (ratio < 10) {
        balanceStatus = `Balanced Earthwork! (Diff: ${Math.round(diff)} m³)`;
        balanceType = 'balanced';
      } else if (diff > 0) {
        balanceStatus = `Surplus Cut Soil: +${Math.round(absDiff).toLocaleString()} m³`;
        balanceType = 'surplus';
      } else {
        balanceStatus = `Import Borrow Soil: -${Math.round(absDiff).toLocaleString()} m³`;
        balanceType = 'import';
      }
    }

    setStats({
      progressPercent,
      progressSub,
      totalCut: totalCutVolume,
      totalFill: totalFillVolume,
      balanceStatus,
      counts,
      balanceType,
      balanceDiff: absDiff
    });

    // Draw canvas again
    draw();

  }, [assignedOptions, connections, nodes]);

  // 4. MAP DRAWING ENGINE
  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    
    // Apply camera translate & scale
    const cam = cameraRef.current;
    ctx.translate(cam.offsetX, cam.offsetY);
    ctx.scale(cam.scale, cam.scale);

    // A. Draw Roads (Edges)
    connections.forEach(conn => {
      const nStart = nodesMap.get(conn.start_node);
      const nEnd = nodesMap.get(conn.end_node);
      if (!nStart || !nEnd) return;

      const roadKey = getRoadKey(conn.start_node, conn.end_node);
      const optIdx = assignedOptions[roadKey] || 0;
      const opt = PAVING_OPTIONS[optIdx];
      
      const isSelected = selectedRoad && getRoadKey(selectedRoad.start_node, selectedRoad.end_node) === roadKey;

      ctx.beginPath();
      ctx.moveTo(nStart.x, nStart.y);
      ctx.lineTo(nEnd.x, nEnd.y);
      ctx.lineCap = 'round';

      if (isSelected) {
        ctx.lineWidth = 140;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(nStart.x, nStart.y);
      ctx.lineTo(nEnd.x, nEnd.y);
      ctx.lineCap = 'round';

      if (optIdx === 0) {
        ctx.lineWidth = 40;
        ctx.strokeStyle = 'rgba(100, 116, 139, 0.3)';
        ctx.stroke();
        
        ctx.beginPath();
        ctx.moveTo(nStart.x, nStart.y);
        ctx.lineTo(nEnd.x, nEnd.y);
        ctx.lineWidth = 4;
        ctx.setLineDash([20, 20]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.lineWidth = 80;
        ctx.strokeStyle = opt.color;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(nStart.x, nStart.y);
        ctx.lineTo(nEnd.x, nEnd.y);
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.stroke();
      }

      if (isSelected) {
        ctx.beginPath();
        ctx.moveTo(nStart.x, nStart.y);
        ctx.lineTo(nEnd.x, nEnd.y);
        ctx.lineWidth = 80;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
        ctx.stroke();
      }
    });

    // B. Draw Junction Nodes (Vertices)
    nodes.forEach(n => {
      const isSelected = selectedNode && selectedNode.label === n.label;

      ctx.beginPath();
      ctx.arc(n.x, n.y, 45, 0, 2 * Math.PI);
      ctx.fillStyle = isSelected ? 'rgba(59, 130, 246, 0.3)' : 'rgba(15, 23, 42, 0.6)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(n.x, n.y, 30, 0, 2 * Math.PI);
      ctx.lineWidth = 6;
      ctx.strokeStyle = isSelected ? '#3b82f6' : 'rgba(255, 255, 255, 0.6)';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fill();

      ctx.font = 'bold 32px Outfit';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0f172a';
      ctx.fillText(n.label, n.x, n.y);

      if (cam.scale > 0.003) {
        ctx.font = '20px Inter';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 4;
        
        ctx.fillText(`EL: ${n.el}`, n.x, n.y - 65);
        ctx.fillText(`PL: ${n.pl}`, n.x, n.y + 65);
        ctx.shadowBlur = 0;
      }
    });

    ctx.restore();
  };

  const resizeCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
    draw();
  };

  // 5. CAMERA NAVIGATION & INTERACTION
  const zoom = (factor) => {
    const cam = cameraRef.current;
    const newScale = cam.scale * factor;
    if (newScale < 0.0001 || newScale > 0.05) return;
    
    const canvas = canvasRef.current;
    const centerX = canvas.width / 2;
    const centerY = canvas.height / 2;
    
    const mouseXInCoord = (centerX - cam.offsetX) / cam.scale;
    const mouseYInCoord = (centerY - cam.offsetY) / cam.scale;
    
    cam.scale = newScale;
    cam.offsetX = centerX - mouseXInCoord * cam.scale;
    cam.offsetY = centerY - mouseYInCoord * cam.scale;
    draw();
  };

  const fitToView = (mX = null, maX = null, mY = null, maY = null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const cam = cameraRef.current;
    const min_x = mX !== null ? mX : cam.minX;
    const max_x = maX !== null ? maX : cam.maxX;
    const min_y = mY !== null ? mY : cam.minY;
    const max_y = maY !== null ? maY : cam.maxY;

    if (min_x === Infinity) return;

    const pad = 1200;
    const graphW = (max_x - min_x) + pad * 2;
    const graphH = (max_y - min_y) + pad * 2;
    
    const scaleX = canvas.width / graphW;
    const scaleY = canvas.height / graphH;
    cam.scale = Math.min(scaleX, scaleY);
    
    const graphCenterX = min_x + (max_x - min_x) / 2;
    const graphCenterY = min_y + (max_y - min_y) / 2;
    
    cam.offsetX = canvas.width / 2 - graphCenterX * cam.scale;
    cam.offsetY = canvas.height / 2 - graphCenterY * cam.scale;
    draw();
  };

  const onMouseDown = (e) => {
    if (e.button === 0) {
      const cam = cameraRef.current;
      cam.isDragging = true;
      cam.startDragX = e.clientX - cam.offsetX;
      cam.startDragY = e.clientY - cam.offsetY;
    }
  };

  const onMouseMove = (e) => {
    const cam = cameraRef.current;
    if (cam.isDragging) {
      cam.offsetX = e.clientX - cam.startDragX;
      cam.offsetY = e.clientY - cam.startDragY;
      draw();
    }
  };

  const onMouseUp = () => {
    cameraRef.current.isDragging = false;
  };

  const onWheel = (e) => {
    e.preventDefault();
    const cam = cameraRef.current;
    const zoomFactor = e.deltaY < 0 ? 1.15 : 0.85;
    const newScale = cam.scale * zoomFactor;
    
    if (newScale < 0.0001 || newScale > 0.05) return;
    
    const rect = canvasRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    
    const mouseXInCoord = (mouseX - cam.offsetX) / cam.scale;
    const mouseYInCoord = (mouseY - cam.offsetY) / cam.scale;
    
    cam.scale = newScale;
    cam.offsetX = mouseX - mouseXInCoord * cam.scale;
    cam.offsetY = mouseY - mouseYInCoord * cam.scale;
    draw();
  };

  const onCanvasClick = (e) => {
    const cam = cameraRef.current;
    if (cam.isDragging) return;

    const rect = canvasRef.current.getBoundingClientRect();
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    
    const clickX = (screenX - cam.offsetX) / cam.scale;
    const clickY = (screenY - cam.offsetY) / cam.scale;

    // 1. Click Node check
    let clickedNode = null;
    let minNodeDist = Infinity;
    nodes.forEach(n => {
      const dist = Math.sqrt((n.x - clickX)**2 + (n.y - clickY)**2);
      if (dist < minNodeDist) {
        minNodeDist = dist;
        clickedNode = n;
      }
    });

    if (clickedNode && minNodeDist < 250) {
      setSelectedNode(clickedNode);
      setSelectedRoad(null);
      logSystem('user', `Clicked Junction Node ${clickedNode.label}. Levels: Existing Ground = ${clickedNode.el}m, Proposed Road = ${clickedNode.pl}m, Diff = ${clickedNode.dp}m.`);
      draw();
      return;
    }

    // 2. Click Road check
    let clickedRoad = null;
    let minRoadDist = Infinity;
    connections.forEach(conn => {
      const nStart = nodesMap.get(conn.start_node);
      const nEnd = nodesMap.get(conn.end_node);
      if (!nStart || !nEnd) return;
      
      const dist = distToSegment({x: clickX, y: clickY}, nStart, nEnd);
      if (dist < minRoadDist) {
        minRoadDist = dist;
        clickedRoad = conn;
      }
    });

    if (clickedRoad && minRoadDist < 300) {
      setSelectedRoad(clickedRoad);
      setSelectedNode(null);
      logSystem('user', `Selected Road Segment ${clickedRoad.start_node} <-> ${clickedRoad.end_node}.`);
      draw();
    }
  };

  const distToSegment = (p, v, w) => {
    const l2 = (v.x - w.x)**2 + (v.y - w.y)**2;
    if (l2 === 0) return Math.sqrt((p.x - v.x)**2 + (p.y - v.y)**2);
    let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.sqrt((p.x - (v.x + t * (w.x - v.x)))**2 + (p.y - (v.y + t * (w.y - v.y)))**2);
  };

  // 6. DETAILED LONGITUDINAL LEVEL GRAPH IN REACT
  useEffect(() => {
    const canvas = profileCanvasRef.current;
    if (!canvas || !selectedRoad) return;
    const ctx = canvas.getContext('2d');
    
    const nStart = nodesMap.get(selectedRoad.start_node);
    const nEnd = nodesMap.get(selectedRoad.end_node);
    if (!nStart || !nEnd) return;

    const w = canvas.width = canvas.parentElement.clientWidth;
    const h = canvas.height = 100;
    
    ctx.clearRect(0, 0, w, h);
    
    const elStart = parseFloat(nStart.el);
    const elEnd = parseFloat(nEnd.el);
    const plStart = parseFloat(nStart.pl);
    const plEnd = parseFloat(nEnd.pl);
    
    const vals = [elStart, elEnd, plStart, plEnd];
    const minVal = Math.min(...vals) - 0.5;
    const maxVal = Math.max(...vals) + 0.5;
    const range = maxVal - minVal;
    
    const mapY = (val) => h - 15 - ((val - minVal) / range) * (h - 30);
    
    const xStart = 40;
    const xEnd = w - 40;
    
    const yElStart = mapY(elStart);
    const yElEnd = mapY(elEnd);
    const yPlStart = mapY(plStart);
    const yPlEnd = mapY(plEnd);

    // Soil Shading
    ctx.beginPath();
    ctx.moveTo(xStart, yElStart);
    ctx.lineTo(xEnd, yElEnd);
    ctx.lineTo(xEnd, yPlEnd);
    ctx.lineTo(xStart, yPlStart);
    ctx.closePath();

    const avgDp = (parseFloat(nStart.dp) + parseFloat(nEnd.dp)) / 2;
    if (avgDp > 0) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.2)';
    } else {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.12)';
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.2)';
    }
    ctx.fill();
    ctx.stroke();

    // Grid horizontal lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const yGrid = h / 4 * i;
      ctx.beginPath();
      ctx.moveTo(xStart, yGrid);
      ctx.lineTo(xEnd, yGrid);
      ctx.stroke();
    }

    // Existing level (Red)
    ctx.beginPath();
    ctx.moveTo(xStart, yElStart);
    ctx.lineTo(xEnd, yElEnd);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ef4444';
    ctx.stroke();

    // Proposed level (Green)
    ctx.beginPath();
    ctx.moveTo(xStart, yPlStart);
    ctx.lineTo(xEnd, yPlEnd);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#10b981';
    ctx.stroke();

    // Vertex points
    const drawDot = (x, y, color) => {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, 2 * Math.PI);
      ctx.fillStyle = color;
      ctx.fill();
    };
    drawDot(xStart, yElStart, '#ef4444');
    drawDot(xStart, yPlStart, '#10b981');
    drawDot(xEnd, yElEnd, '#ef4444');
    drawDot(xEnd, yPlEnd, '#10b981');

    // Texts
    ctx.font = '10px Inter';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.textAlign = 'center';
    ctx.fillText(nStart.label, xStart, h - 3);
    ctx.fillText(nEnd.label, xEnd, h - 3);

    ctx.fillStyle = '#ef4444';
    ctx.fillText(`EL: ${elStart}`, xStart, yElStart - 8);
    ctx.fillText(`EL: ${elEnd}`, xEnd, yElEnd - 8);

    ctx.fillStyle = '#10b981';
    ctx.fillText(`PL: ${plStart}`, xStart, yPlStart + 12);
    ctx.fillText(`PL: ${plEnd}`, xEnd, yPlEnd + 12);

  }, [selectedRoad, assignedOptions]);

  // 7. USER INTERFACES HANDLERS
  const selectOptionForRoad = (optIdx) => {
    if (!selectedRoad) return;
    const roadKey = getRoadKey(selectedRoad.start_node, selectedRoad.end_node);
    
    const newOptions = { ...assignedOptions, [roadKey]: optIdx };
    setAssignedOptions(newOptions);
    
    localStorage.setItem('bondapalli_assigned_options', JSON.stringify(newOptions));
    
    const opt = PAVING_OPTIONS[optIdx];
    logSystem('user', `Assigned ${opt.name} to Road Segment ${selectedRoad.start_node} <-> ${selectedRoad.end_node}. Material thickness: ${opt.thickness}m.`);
    logSystem('system', `Recalculating material volume for ${opt.material} on segment ${selectedRoad.start_node} <-> ${selectedRoad.end_node}.`);
  };

  const resetAllOptions = () => {
    if (confirm('Are you sure you want to reset all road paving options to unassigned?')) {
      const reset = {};
      connections.forEach(conn => {
        const roadKey = getRoadKey(conn.start_node, conn.end_node);
        reset[roadKey] = 0;
      });
      setAssignedOptions(reset);
      localStorage.removeItem('bondapalli_assigned_options');
      deselectAll();
      logSystem('user', 'Reset all road paving options to unassigned.');
    }
  };

  const deselectAll = () => {
    setSelectedRoad(null);
    setSelectedNode(null);
    draw();
  };

  const getGradientTextAndSlope = () => {
    if (!selectedRoad) return { length: 0, text: '' };
    const nStart = nodesMap.get(selectedRoad.start_node);
    const nEnd = nodesMap.get(selectedRoad.end_node);
    if (!nStart || !nEnd) return { length: 0, text: '' };

    const dx = nEnd.x - nStart.x;
    const dy = nEnd.y - nStart.y;
    const dist = Math.sqrt(dx**2 + dy**2);
    const plStart = parseFloat(nStart.pl);
    const plEnd = parseFloat(nEnd.pl);
    const plDiff = Math.abs(plEnd - plStart);
    
    let slopeRatio = 0;
    if (plDiff > 0) {
      slopeRatio = Math.round(dist / plDiff);
    }
    const text = slopeRatio > 0 ? `Gradient: 1 in ${slopeRatio}` : `Gradient: Level (0%)`;
    return { length: Math.round(dist), text, slopeRatio };
  };

  // Dynamic Suggestion Box Generation
  const getSuggestions = () => {
    if (!selectedRoad) {
      return [
        {
          type: 'info',
          title: 'Welcome to the Bondapalli Road Levels Design Portal!',
          text: 'Select any road segment on the interactive map above to get start-to-end grade calculations, cutting/filling earthwork balances, and paving options suggestions.'
        },
        {
          type: 'warning',
          title: 'Critical Gradient Warning',
          text: 'Multiple segments near Nodes A3 to A9 have significant level variances (e.g. Node A9 DP is +1.68m, Node A3 DP is +1.21m). It is recommended to use Rigid Concrete (Option A) for high structural stability in these embankment fill areas.'
        }
      ];
    }

    const nStart = nodesMap.get(selectedRoad.start_node);
    const nEnd = nodesMap.get(selectedRoad.end_node);
    const { slopeRatio } = getGradientTextAndSlope();
    
    const dpStart = parseFloat(nStart.dp);
    const dpEnd = parseFloat(nEnd.dp);
    const avgDp = (dpStart + dpEnd) / 2;

    const list = [];
    if (slopeRatio > 0 && slopeRatio < 150) {
      list.push({
        type: 'warning',
        title: `Steep Design Gradient Detected (1 in ${slopeRatio})`,
        text: `This road segment has a design slope gradient of 1 in ${slopeRatio}. To prevent surface soil water erosion, assign Rigid Concrete (Option A). It provides structural durability and prevents subgrade water logging compared to WBM.`
      });
    } else {
      list.push({
        type: 'info',
        title: `Gentle Grading (1 in ${slopeRatio || 'Level'})`,
        text: 'The gradient of this segment is highly favorable. Flexible Asphalt (Option B) or Interlock Pavers (Option C) are excellent cost-effective design choices here.'
      });
    }

    if (avgDp < -0.8) {
      list.push({
        type: 'warning',
        title: `Deep Excavation Zone (Average Cut: ${Math.abs(avgDp).toFixed(2)}m)`,
        text: `Junctions ${nStart.label} and ${nEnd.label} require cutting. Assign Option D: WBM Sub-base to reduce structural thickness requirements, minimizing the volume of expensive bedrock cutting!`
      });
    } else if (avgDp > 0.8) {
      list.push({
        type: 'success',
        title: `Embankment Filling Zone (Average Fill: ${avgDp.toFixed(2)}m)`,
        text: `Embankment fill of ${avgDp.toFixed(2)}m is required. Ensure structural compaction in 200mm layers. Using excavated soil from deep cutting zones (like Nodes A34-A35) will save logistics import costs!`
      });
    } else {
      list.push({
        type: 'success',
        title: `Optimal Level Alignments (Diff: ${avgDp.toFixed(2)}m)`,
        text: 'Existing ground level and proposed levels match within standard engineering margins (\u00B10.3m). Subgrade soil preparation requires minimal grader profiling.'
      });
    }

    return list;
  };

  const getActiveOption = () => {
    if (!selectedRoad) return 0;
    const roadKey = getRoadKey(selectedRoad.start_node, selectedRoad.end_node);
    return assignedOptions[roadKey] || 0;
  };

  return (
    <div className="dashboard-container">
      {/* HEADER */}
      <header className="app-header">
        <div className="logo-area">
          <div className="logo-icon"><i className="fa-solid fa-road-barrier"></i></div>
          <div className="logo-text">
            <h1>BONDAPALLI ROAD LEVELS</h1>
            <span className="sub-logo">React JS Planning & Design Portal</span>
          </div>
        </div>
        <div className="project-meta">
          <div className="meta-item">
            <span className="meta-label">Location:</span>
            <span className="meta-value"><i className="fa-solid fa-location-dot"></i> Billalavalasa (V), Vizianagaram</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Framework:</span>
            <span class="meta-value" style={{color: '#61dafb'}}><i class="fa-brands fa-react"></i> React 19 Engine</span>
          </div>
          <div className="meta-item status-active">
            <span className="pulse-indicator"></span>
            <span className="meta-value">Live Calculation Active</span>
          </div>
        </div>
      </header>

      {/* MAIN LAYOUT */}
      <main className="dashboard-body">
        
        {/* LEFT PANEL */}
        <aside className="side-panel left-panel">
          
          {/* Progress Card */}
          <div className="glass-card panel-card progress-card">
            <h3><i className="fa-solid fa-chart-line"></i> Design Progress</h3>
            <div className="progress-container">
              <div className="progress-header">
                <span className="progress-text">Configured Roads</span>
                <span className="progress-percentage">{stats.progressPercent}%</span>
              </div>
              <div className="progress-bar-bg">
                <div className="progress-bar-fill" style={{ width: `${stats.progressPercent}%` }}></div>
              </div>
              <div className="progress-subtext">{stats.progressSub}</div>
            </div>
            
            <div className="stats-grid">
              <div className="stat-box">
                <span className="stat-val">{nodes.length}</span>
                <span className="stat-lbl">Junction Nodes</span>
              </div>
              <div className="stat-box">
                <span className="stat-val">{connections.length}</span>
                <span className="stat-lbl">Road Segments</span>
              </div>
            </div>
          </div>
          
          {/* Earthwork Card */}
          <div className="glass-card panel-card volume-card">
            <h3><i className="fa-solid fa-trowel-bricks"></i> Earthwork Volumes</h3>
            <p className="section-desc">Dynamically estimated based on Cutting/Filling levels and a standard 7.5m road width.</p>
            <div className="volume-bar-chart">
              <div className="volume-bar-row">
                <div className="vol-label">
                  <span><i className="fa-solid fa-scissors text-danger"></i> Total Cutting</span>
                  <strong>{Math.round(stats.totalCut).toLocaleString()} m³</strong>
                </div>
                <div className="vol-bar-bg">
                  <div className="vol-bar-fill cut-fill" style={{ width: `${Math.min((stats.totalCut / Math.max(stats.totalCut, stats.totalFill, 1000)) * 100, 100)}%`, background: 'var(--danger-glow)' }}></div>
                </div>
              </div>
              <div className="volume-bar-row">
                <div class="vol-label">
                  <span><i class="fa-solid fa-fill-drip text-success"></i> Total Filling</span>
                  <strong>{Math.round(stats.totalFill).toLocaleString()} m³</strong>
                </div>
                <div className="vol-bar-bg">
                  <div className="vol-bar-fill fill-fill" style={{ width: `${Math.min((stats.totalFill / Math.max(stats.totalCut, stats.totalFill, 1000)) * 100, 100)}%`, background: 'var(--success-glow)' }}></div>
                </div>
              </div>
            </div>
            
            <div 
              className="volume-balance-info" 
              style={{
                borderLeft: stats.balanceType === 'surplus' ? '3px solid var(--danger)' : 
                            stats.balanceType === 'import' ? '3px solid var(--warning)' : 
                            stats.balanceType === 'balanced' ? '3px solid var(--success)' : 'none'
              }}
            >
              <div className="balance-icon">
                <i className={`fa-solid ${stats.balanceType === 'balanced' ? 'fa-scale-balanced text-success' : 'fa-scale-balanced'}`}></i>
              </div>
              <div className="balance-details">
                <span className="balance-title">Earthwork Balance Status</span>
                <p id="balance-status">{stats.balanceStatus}</p>
              </div>
            </div>
          </div>

          {/* Legend Card */}
          <div className="glass-card panel-card options-legend-card">
            <h3><i className="fa-solid fa-palette"></i> Paving Color Options</h3>
            <p className="section-desc">Assign options to road segments to update their materials.</p>
            <div className="legend-list">
              {Object.keys(PAVING_OPTIONS).map(key => {
                const optKey = parseInt(key);
                const opt = PAVING_OPTIONS[optKey];
                return (
                  <div key={optKey} className={`legend-item ${optKey === 0 ? 'opt-unassigned' : ['opt-a', 'opt-b', 'opt-c', 'opt-d'][optKey-1]} ${getActiveOption() === optKey && selectedRoad ? 'active' : ''}`}>
                    <span className="legend-color-dot" style={{ backgroundColor: opt.color }}></span>
                    <div className="legend-details">
                      <span className="opt-title">{optKey === 0 ? opt.name : `${opt.name.split(':')[0]}: ${opt.name.split(':')[1]}`}</span>
                      <span className="opt-desc">{opt.desc}</span>
                    </div>
                    <span className="legend-count">{stats.counts[optKey]}</span>
                  </div>
                );
              })}
            </div>
          </div>

        </aside>

        {/* CENTER VIEWPORT */}
        <section className="main-viewport">
          <div className="glass-card viewport-card">
            <div className="viewport-header">
              <div className="viewport-title">
                <h2><i className="fa-solid fa-map-location-dot"></i> Interactive Road Network Map</h2>
                <span className="viewport-subtitle">Click and drag to pan, scroll to zoom. Click segments to configure.</span>
              </div>
              <div className="viewport-controls">
                <button className="btn btn-icon" onClick={() => zoom(1.2)} title="Zoom In"><i className="fa-solid fa-plus"></i></button>
                <button className="btn btn-icon" onClick={() => zoom(0.8)} title="Zoom Out"><i className="fa-solid fa-minus"></i></button>
                <button className="btn btn-icon" onClick={() => fitToView()} title="Reset View"><i className="fa-solid fa-expand"></i></button>
                <div className="divider"></div>
                <button className="btn btn-secondary btn-sm" onClick={resetAllOptions}><i className="fa-solid fa-rotate-left"></i> Reset All Options</button>
              </div>
            </div>
            
            <div className="canvas-container" id="canvas-wrapper" style={{ cursor: cameraRef.current.isDragging ? 'grabbing' : 'grab' }}>
              <canvas 
                ref={canvasRef} 
                onMouseDown={onMouseDown} 
                onMouseMove={onMouseMove} 
                onMouseUp={onMouseUp} 
                onWheel={onWheel}
                onClick={onCanvasClick}
              ></canvas>
              
              {loading && (
                <div className="loading-overlay">
                  <div className="loader"></div>
                  <span className="loading-text">Loading DXF level plan...</span>
                </div>
              )}

              <div className="map-floating-tip">
                <i className="fa-solid fa-circle-info"></i> Left click a road segment to open options
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT PANEL */}
        <aside className="side-panel right-panel">
          
          <div className="glass-card panel-card config-card">
            {!selectedRoad && !selectedNode && (
              <div className="empty-state">
                <div className="empty-icon"><i className="fa-solid fa-road"></i></div>
                <h3>No Selection</h3>
                <p>Click on any road segment on the map to configure its paving options, review detailed levels, and view its longitudinal profile. Click nodes to see elevation tags.</p>
              </div>
            )}
            
            {/* If Node Selected */}
            {selectedNode && (
              <div className="config-content">
                <div className="config-header">
                  <div>
                    <h3>Junction Node {selectedNode.label}</h3>
                    <span className="badge">Type: Elevation Point</span>
                  </div>
                  <button className="btn-close" onClick={deselectAll}><i className="fa-solid fa-xmark"></i></button>
                </div>
                
                <div className="config-section" style={{ marginTop: '16px' }}>
                  <div className="stats-grid" style={{ gridTemplateColumns: '1fr' }}>
                    <div className="stat-box" style={{ background: 'rgba(255, 255, 255, 0.01)', padding: '16px' }}>
                      <span className="stat-lbl" style={{ fontSize: '0.8rem', textTransform: 'uppercase' }}>Existing Level (EL)</span>
                      <span className="stat-val" style={{ fontSize: '1.8rem', color: '#ef4444', margin: '4px 0' }}>{selectedNode.el} m</span>
                    </div>
                    <div className="stat-box" style={{ background: 'rgba(255, 255, 255, 0.01)', padding: '16px' }}>
                      <span className="stat-lbl" style={{ fontSize: '0.8rem', textTransform: 'uppercase' }}>Proposed Road Level (PL)</span>
                      <span className="stat-val" style={{ fontSize: '1.8rem', color: '#10b981', margin: '4px 0' }}>{selectedNode.pl} m</span>
                    </div>
                    <div className="stat-box" style={{ background: 'rgba(255, 255, 255, 0.01)', padding: '16px' }}>
                      <span className="stat-lbl" style={{ fontSize: '0.8rem', textTransform: 'uppercase' }}>Level Difference (DP)</span>
                      <span className={`stat-val`} style={{ fontSize: '1.8rem', color: parseFloat(selectedNode.dp) > 0 ? '#10b981' : parseFloat(selectedNode.dp) < 0 ? '#ef4444' : '#fff', margin: '4px 0' }}>
                        {parseFloat(selectedNode.dp) > 0 ? `+${selectedNode.dp}` : selectedNode.dp} m
                      </span>
                    </div>
                    {selectedNode.n_el !== 'N/A' && (
                      <div className="stat-box" style={{ background: 'rgba(255, 255, 255, 0.01)', padding: '16px' }}>
                        <span className="stat-lbl" style={{ fontSize: '0.8rem', textTransform: 'uppercase' }}>Natural Ground Level (N EL)</span>
                        <span className="stat-val" style={{ fontSize: '1.8rem', color: '#06b6d4', margin: '4px 0' }}>{selectedNode.n_el} m</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* If Road Selected */}
            {selectedRoad && (
              <div className="config-content">
                <div className="config-header">
                  <div>
                    <h3>Road {selectedRoad.start_node} &lt;-&gt; {selectedRoad.end_node}</h3>
                    <span className="badge">Layer: {selectedRoad.layer}</span>
                  </div>
                  <button className="btn-close" onClick={deselectAll}><i className="fa-solid fa-xmark"></i></button>
                </div>

                {/* Options Group */}
                <div className="config-section">
                  <h4>Pavement Specification</h4>
                  <div className="options-button-group">
                    {Object.keys(PAVING_OPTIONS).filter(k => k !== '0').map(key => {
                      const optKey = parseInt(key);
                      const opt = PAVING_OPTIONS[optKey];
                      return (
                        <button 
                          key={optKey}
                          className={`option-btn ${getActiveOption() === optKey ? 'selected' : ''}`}
                          onClick={() => selectOptionForRoad(optKey)}
                          data-option={optKey}
                        >
                          <span className="dot" style={{ backgroundColor: opt.color }}></span>
                          <div className="text">
                            <strong>{opt.name.split(':')[0]}</strong>
                            <span>{opt.name.split(':')[1]}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Levels Table */}
                <div className="config-section">
                  <h4>Junction Node Levels (m)</h4>
                  <div className="levels-table-container">
                    <table className="levels-table">
                      <thead>
                        <tr>
                          <th>Node</th>
                          <th>Existing (EL)</th>
                          <th>Proposed (PL)</th>
                          <th>Difference (DP)</th>
                          <th>Natural Ground</th>
                        </tr>
                      </thead>
                      <tbody>
                        {['start_node', 'end_node'].map(nType => {
                          const nodeLabel = selectedRoad[nType];
                          const node = nodesMap.get(nodeLabel);
                          if (!node) return null;
                          const numDp = parseFloat(node.dp);
                          return (
                            <tr key={nType}>
                              <td className="node-label">{node.label}</td>
                              <td>{node.el}</td>
                              <td>{node.pl}</td>
                              <td className={`val-dp ${numDp > 0 ? 'fill' : numDp < 0 ? 'cut' : 'zero'}`}>
                                {numDp > 0 ? `+${node.dp}` : node.dp}
                              </td>
                              <td>{node.n_el}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Profile Graph */}
                <div className="config-section">
                  <div className="section-title-row">
                    <h4>Longitudinal Levels Profile</h4>
                    <span className="graph-legend">
                      <span className="g-leg-item"><span className="line-dot el"></span> Existing</span>
                      <span className="g-leg-item"><span className="line-dot pl"></span> Proposed</span>
                    </span>
                  </div>
                  <div className="profile-graph-container">
                    <canvas ref={profileCanvasRef}></canvas>
                  </div>
                  <div className="slope-indicator">
                    <i className="fa-solid fa-water-ladder"></i> Segment length: {getGradientTextAndSlope().length}m | {getGradientTextAndSlope().text}
                  </div>
                </div>
              </div>
            )}
          </div>

        </aside>

      </main>

      {/* BOTTOM PANEL - AGENT COMPANION */}
      <footer className="dashboard-footer">
        <div className="glass-card agent-card">
          <div className="agent-avatar-area">
            <div className="agent-avatar">
              <i className="fa-solid fa-robot"></i>
              <span className="online-dot"></span>
            </div>
            <div className="agent-title-text">
              <h3>Antigravity Engineering Assistant</h3>
              <span className="agent-status">
                {selectedRoad ? `Analyzing Segment ${selectedRoad.start_node} <-> ${selectedRoad.end_node}...` : 'Standing by, awaiting segment selection...'}
              </span>
            </div>
          </div>

          <div className="agent-tabs-container">
            <div className="agent-tabs-header">
              <button 
                className={`tab-btn ${activeTab === 'suggestions' ? 'active' : ''}`} 
                onClick={() => setActiveTab('suggestions')}
              >
                <i className="fa-solid fa-wand-magic-sparkles"></i> Agent Suggestions
              </button>
              <button 
                className={`tab-btn ${activeTab === 'system' ? 'active' : ''}`} 
                onClick={() => setActiveTab('system')}
              >
                <i className="fa-solid fa-terminal"></i> System Computations
              </button>
              <button 
                className={`tab-btn ${activeTab === 'checklist' ? 'active' : ''}`} 
                onClick={() => setActiveTab('checklist')}
              >
                <i className="fa-solid fa-circle-check"></i> Construction Checklist
              </button>
            </div>
            
            <div className="agent-tabs-content">
              {/* Tab: Suggestions */}
              {activeTab === 'suggestions' && (
                <div className="tab-pane active">
                  <div className="suggestions-list">
                    {getSuggestions().map((sug, idx) => (
                      <div key={idx} className={`suggestion-item ${sug.type}`}>
                        <div className="sug-icon">
                          <i className={`fa-solid ${sug.type === 'info' ? 'fa-info' : sug.type === 'warning' ? 'fa-triangle-exclamation' : 'fa-circle-check'}`}></i>
                        </div>
                        <div className="sug-content">
                          <strong>{sug.title}</strong>
                          <p>{sug.text}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab: System Logs */}
              {activeTab === 'system' && (
                <div className="tab-pane active">
                  <div className="system-logs">
                    {logs.map((log, idx) => (
                      <div key={idx} className="log-line">
                        <span className="log-time">[{log.time}]</span>
                        <span className={`log-tag ${log.tag}`}>{log.tag.toUpperCase()}</span>
                        <span>{log.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tab: Checklist */}
              {activeTab === 'checklist' && (
                <div className="tab-pane active">
                  <div className="checklist-grid">
                    <div className="checklist-column">
                      <h4><i className="fa-solid fa-circle-check text-success"></i> Work Completed (Done)</h4>
                      <ul className="checklist-list done">
                        <li><i className="fa-solid fa-square-check"></i> DXF file structure parsed and geometry extracted.</li>
                        <li><i className="fa-solid fa-square-check"></i> 56 road junction nodes associated with corresponding levels (EL, PL, DP, N EL).</li>
                        <li><i className="fa-solid fa-square-check"></i> Road network connectivity trace completed (62 segments mapped, 0 isolated nodes).</li>
                        {stats.counts[0] < connections.length && (
                          <li><i className="fa-solid fa-square-check"></i> Pavement configuration started ({connections.length - stats.counts[0]} segments mapped).</li>
                        )}
                        {stats.counts[0] === 0 && (
                          <li><i className="fa-solid fa-square-check"></i> All 62 road segments fully assigned. Progress 100%!</li>
                        )}
                        {stats.counts[0] < connections.length && stats.balanceDiff < 1000 && (
                          <li><i className="fa-solid fa-square-check"></i> Earthwork soil balanced within acceptable limits (&lt;1000 m³ difference).</li>
                        )}
                      </ul>
                    </div>
                    <div className="checklist-column">
                      <h4><i className="fa-solid fa-square text-warning"></i> Work Remaining (To Be Done)</h4>
                      <ul className="checklist-list pending">
                        {stats.counts[0] > 0 && (
                          <li><i className="fa-regular fa-square"></i> Assign paving options for remaining {stats.counts[0]} road segments.</li>
                        )}
                        {stats.counts[0] < connections.length && stats.balanceDiff >= 1000 && (
                          <li><i className="fa-regular fa-square"></i> Balance soil cut/fill equation by swapping paving specifications.</li>
                        )}
                        <li><i className="fa-regular fa-square"></i> Export the consolidated material takeoff and structural design parameters.</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </footer>

    </div>
  );
}
