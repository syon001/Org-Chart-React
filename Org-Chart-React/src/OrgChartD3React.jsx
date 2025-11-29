// src/OrgChartTopDown.jsx
import React, { useEffect, useRef, useState } from "react";
import * as d3 from "d3";

export default function OrgChartTopDown({
  src = "/employee-details.json",
  width = 1400,
  height = 800,
  nodeWidth = 180,
  nodeHeight = 60,
  horizGap = 220, // horizontal gap between siblings
  vertGap = 18, // vertical gap between levels
  debug = false, // set true to see console logs
}) {
  const svgRef = useRef(null);
  const [dataLoaded, setDataLoaded] = useState(null);
  const rootRef = useRef(null);
  const zoomRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error(`Failed to fetch ${src}: ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        const topArray = Array.isArray(json) ? json : [json];
        const wrapped = {
          id: "company-root",
          name: "NovaSphere Technologies",
          title: "",
          children: topArray,
        };
        setDataLoaded(wrapped);
      } catch (err) {
        console.error(err);
        setDataLoaded({ error: err.message });
      }
    })();
    return () => (cancelled = true);
  }, [src]);

  useEffect(() => {
    if (!dataLoaded || dataLoaded.error) return;
    const svgEl = svgRef.current;
    if (!svgEl) return;

    // clear previous
    d3.select(svgEl).selectAll("*").remove();

    // clone data (we mutate)
    const rootData = JSON.parse(JSON.stringify(dataLoaded));
    (function assignUids(n) {
      n._uid = n._uid || Math.random().toString(36).slice(2, 9);
      if (n.children) n.children.forEach(assignUids);
    })(rootData);

    const root = d3.hierarchy(rootData);
    root.x0 = width / 2;
    root.y0 = 0;
    if (root.children) root.children.forEach(collapse);
    rootRef.current = root;

    const svg = d3.select(svgEl).attr("viewBox", `0 0 ${width} ${height}`).attr("preserveAspectRatio", "xMidYMid meet");
    const g = svg.append("g").attr("class", "chart-root");

    // zoom / pan
    const zoomed = (event) => g.attr("transform", event.transform);
    const zoom = d3.zoom().scaleExtent([0.4, 2.5]).on("zoom", zoomed);
    zoomRef.current = zoom;
    svg.call(zoom);

    // tree layout: nodeSize uses [horizontalSpacing, verticalSpacing] for top-down
    const tree = d3.tree().nodeSize([nodeWidth + horizGap, nodeHeight + vertGap * 2]);

    // ---- CENTERING helper (safe) ----
    function centerChart(animated = true) {
      try {
        const gNode = g.node();
        if (!gNode) return false;
        const bbox = gNode.getBBox();
        if (!bbox || bbox.width === 0 || bbox.height === 0) {
          if (debug) console.warn("centerChart: invalid bbox, skipping", bbox);
          return false;
        }

        // compute scale so content fits horizontally with some padding
        const svgRect = svgEl.getBoundingClientRect();
        const pad = 80; // padding around chart
        const scaleX = (svgRect.width - pad) / bbox.width;
        const scaleY = (svgRect.height - pad) / bbox.height;
        // pick the smaller scale but clamp to zoom limits
        let scale = Math.min(scaleX, scaleY, 1);
        scale = Math.max(0.4, Math.min(scale, 2.5));

        // translate so bbox center goes to svg center (with small top offset)
        const x = svgRect.width / 2 - (bbox.x + bbox.width / 2) * scale;
        const y = 60 - bbox.y * scale; // top padding approx 60px
        const t = d3.zoomIdentity.translate(x, y).scale(scale);

        if (animated) {
          svg.transition().duration(450).call(zoom.transform, t);
        } else {
          svg.call(zoom.transform, t);
        }
        if (debug) console.log("centerChart: applied transform", { scale, x, y, bbox });
        return true;
      } catch (e) {
        if (debug) console.error("centerChart error", e);
        return false;
      }
    }

    // update + render
    update(root, true);

    function update(source, initial = false) {
      const treeData = tree(root);
      const nodes = treeData.descendants();
      const links = treeData.links();

      nodes.forEach((d) => (d.y = d.depth * (nodeHeight + vertGap * 2)));

      // LINKS
      const link = g.selectAll("path.link").data(links, (d) => d.target.data._uid || (d.target.data._uid = genId()));
      link.exit().transition().duration(300).attr("d", (d) => verticalDiagonal(d, d.source)).remove();

      const linkEnter = link
        .enter()
        .append("path")
        .attr("class", "link")
        .attr("fill", "none")
        .attr("stroke", "#9CA3AF")
        .attr("stroke-width", 1.4)
        .attr("stroke-opacity", 0.8)
        .attr("d", (d) => verticalDiagonal(d, d.source));

      linkEnter.merge(link).transition().duration(300).attr("d", (d) => verticalDiagonal(d, d.target));

      // NODES
      const node = g.selectAll("g.node").data(nodes, (d) => d.data._uid || (d.data._uid = genId()));

      const nodeExit = node
        .exit()
        .transition()
        .duration(300)
        .attr("transform", (d) => `translate(${source.x0},${source.y0})`)
        .style("opacity", 0)
        .remove();

      const nodeEnter = node
        .enter()
        .append("g")
        .attr("class", "node")
        .attr("transform", (d) => `translate(${source.x0},${source.y0})`)
        .style("opacity", 0)
        .on("click", (event, d) => {
          event.stopPropagation();
          toggle(d);
          update(d);
        });

      nodeEnter
        .append("rect")
        .attr("width", nodeWidth)
        .attr("height", nodeHeight)
        .attr("x", -nodeWidth / 2)
        .attr("y", -nodeHeight / 2)
        .attr("rx", 8)
        .attr("ry", 8)
        .attr("fill", (d) => (d.depth === 0 ? "#ffffff" : "#fff"))
        .attr("stroke", "#374151")
        .attr("stroke-width", 1)
        .style("filter", "drop-shadow(0 2px 4px rgba(0,0,0,0.06))");

      nodeEnter
        .append("text")
        .attr("x", -nodeWidth / 2 + 12)
        .attr("y", -6)
        .attr("text-anchor", "start")
        .style("font-weight", 700)
        .style("font-size", 13)
        .text((d) => d.data.name || d.data.title || "—");

      nodeEnter
        .append("text")
        .attr("x", -nodeWidth / 2 + 12)
        .attr("y", 12)
        .attr("text-anchor", "start")
        .style("font-size", 11)
        .style("fill", "#475569")
        .text((d) => d.data.title || (d.data.raw && d.data.raw.job_title) || "");

      nodeEnter
        .append("text")
        .attr("class", "expander")
        .attr("x", 0)
        .attr("y", nodeHeight / 2 - 8)
        .attr("text-anchor", "middle")
        .style("font-weight", 700)
        .style("font-size", 12)
        .style("pointer-events", "none")
        .text((d) => (d.children || d._children ? (d.children ? "−" : "+") : ""));

      const nodeMerge = nodeEnter.merge(node);
      nodeMerge
        .transition()
        .duration(300)
        .attr("transform", (d) => `translate(${d.x},${d.y})`)
        .style("opacity", 1);

      nodeMerge.select("text.expander").text((d) => (d.children || d._children ? (d.children ? "−" : "+") : ""));

      nodes.forEach((d) => {
        d.x0 = d.x;
        d.y0 = d.y;
      });

      // after rendering transitions are scheduled; center once we think DOM is ready
      // use requestAnimationFrame twice to wait for layout
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const ok = centerChart(!initial); // animate on subsequent updates, instant on initial
          if (!ok && debug) console.warn("centerChart didn't run (bbox not ready). You can call centerChart later.");
        });
      });
    }

    function verticalDiagonal(link, to) {
      const s = { x: link.source.x, y: link.source.y };
      const t = { x: link.target.x, y: link.target.y };
      const midY = (s.y + t.y) / 2;
      const startY = s.y + nodeHeight / 2;
      const endY = t.y - nodeHeight / 2;
      return `M ${s.x} ${startY} C ${s.x} ${midY}, ${t.x} ${midY}, ${t.x} ${endY}`;
    }

    function collapse(d) {
      if (d.children) {
        d._children = d.children;
        d._children.forEach(collapse);
        d.children = null;
      }
    }
    function toggle(d) {
      if (d.children) {
        d._children = d.children;
        d.children = null;
      } else {
        d.children = d._children;
        d._children = null;
      }
    }
    function genId() {
      return Math.random().toString(36).slice(2, 9);
    }

    // click on background to collapse non-root children
    svg.on("click", () => {
      const r = rootRef.current;
      if (!r) return;
      if (r.children) r.children.forEach((c) => collapse(c));
      update(r);
    });

    // cleanup
    return () => {
      d3.select(svgEl).selectAll("*").remove();
    };
  }, [dataLoaded, width, height, nodeWidth, nodeHeight, horizGap, vertGap, debug]);

  if (!dataLoaded) return <div>Loading data...</div>;
  if (dataLoaded.error) return <div style={{ color: "red" }}>Error: {dataLoaded.error}</div>;

  return (
    <div style={{ width: "100%", height: "100%", overflow: "auto", padding: 8 }}>
      {/* Make sure the parent container has a height (e.g. style or css). */}
      <svg ref={svgRef} width={width} height={height} />
    </div>
  );
}
