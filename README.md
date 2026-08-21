# 🛣️ Bondapalli Road Levels Design Portal

An interactive, premium civil engineering Single Page Application (SPA) designed to visualize, analyze, and manage the road layout plan and elevation design levels for the layout project at **Billalavalasa Village, Bondapalli Mandal, Vizianagaram District, Andhra Pradesh, India**.

The geometry, road network connections, and elevations are reverse-engineered directly from the municipal PreDCR drawing:
`BONDAPALLI PREDCR - ROAD LEVELS-18-02-2023.dxf`

---

## 🌟 Key Features

1. **High-Fidelity CAD-to-Canvas Engine**:
   - Renders all 56 road junction nodes and 62 topological road alignments on an HTML5 `<canvas>`.
   - Native pan and zoom support (click-and-drag to pan, mouse scroll to zoom).
2. **Interactive Paving Configurator**:
   - Assign different pavement options to road segments to update their specifications and materials.
   - **Option A (Red)**: CC Rigid Pavement (M30, 150mm) - High traffic durability.
   - **Option B (Blue)**: Flexible Asphalt (50mm BC + 70mm DBM) - Smooth highway standard.
   - **Option C (Green)**: Interlock Pavers (80mm Blocks) - Eco-drainage friendly.
   - **Option D (Yellow)**: WBM Gravel subbase standard.
3. **Longitudinal Profile Viewer**:
   - Generates real-time vertical alignment cross-sections of the selected road segment.
   - Highlights the Existing Ground Level (EL, Red Line) vs Proposed Level (PL, Green Line).
   - Visually indicates the structural cutting (excavation) area in red and filling (embankment) area in green.
4. **Dynamic Earthwork Volume Recalculations**:
   - Estimates excavation (cutting) and embankment (filling) volumes in real-time.
   - Dynamically updates as you assign different paving specifications.
   - Features an Earthwork Balance status indicator to optimize borrow/disposal logistics.
5. **State Persistence**:
   - Saves all road paving options in `LocalStorage`, preserving design configurations between browser refreshes.
6. **Intelligent AI Companion Panel**:
   - **Agent Suggestions**: Structural civil recommendations based on selected segment grade slope gradients and cut/fill depths.
   - **System Logs**: Background computations tracking volume equations and gradients.
   - **Checklist Console**: Dynamic Done vs To Be Done milestones.

---

## 🛠️ Technology Stack

* **Framework**: [Vite](https://vite.dev/) (Ultra-fast modern frontend tool)
* **Logic**: Vanilla ES6+ Javascript
* **Styling**: Vanilla CSS3 (Sleek slate-dark theme, glassmorphic styling, and Outfit/Inter typography)
* **Graphics**: HTML5 Canvas Context 2D
* **Icons**: [FontAwesome 6](https://fontawesome.com/)

---

## 📂 Project Directory Structure

```
D:\bondapalli-road-levels\
├── index.html          # Main HTML structure with glassmorphic cards
├── package.json        # Project scripts and dependencies
├── src\
│   ├── main.js         # Core application logic, canvas drawing, and calculations
│   ├── style.css       # Premium CSS styles, gradients, and custom scrollbars
│   └── data\
│       ├── nodes.json  # Extracted coordinates, EL, PL, DP, N EL values for 56 nodes
│       └── connections.json # tranced topological connections between nodes
└── dist\               # Optimized production bundle
```

---

## 🚀 How to Run the Project Locally

Ensure you have [Node.js](https://nodejs.org/) installed (Node 18+ recommended).

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Start the local development server**:
   ```bash
   npm run dev
   ```
3. **Open your browser** and navigate to:
   [http://localhost:5173/](http://localhost:5173/)

4. **Build the optimized production bundle**:
   ```bash
   npm run build
   ```
5. **Preview the production build locally**:
   ```bash
   npm run preview
   ```

---

## 📐 Civil Formulas Used in Calculations

* **Segment Length ($L$)**:
  $$L = \sqrt{(X_{end} - X_{start})^2 + (Y_{end} - Y_{start})^2}$$
* **Standard Road Width ($W$)**: 7.5 meters.
* **Effective Cut/Fill Elevation Difference ($DP_{eff}$)**:
  $$DP_{start\_eff} = DP_{start} - T_{pave}$$
  $$DP_{end\_eff} = DP_{end} - T_{pave}$$
  *(where $T_{pave}$ represents the pavement subgrade excavation thickness for the selected option)*
* **Volumetric Earthworks ($V$)**:
  $$V = \frac{DP_{start\_eff} + DP_{end\_eff}}{2} \times L \times W$$
  - If $V > 0$: **Embankment Filling Volume** ($m^3$)
  - If $V < 0$: **Excavation Cutting Volume** ($m^3$)
