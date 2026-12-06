import dagre from '@dagrejs/dagre';
import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow, useEdgesState, useNodesState,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useEffect, useMemo, useState } from 'react';
import { primaryKey } from '../lib/relations';
import type { Column, Relation, Table } from '../lib/types';

type TableNode = Node<{ name: string; columns: (Column & { key: string })[]; selected: boolean }, 'table'>;

const WIDTH = 260;

function TableCard({ data }: NodeProps<TableNode>) {
  return (
    <div className={`er-table${data.selected ? ' selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="er-title">{data.name}</div>
      {data.columns.map((c) => (
        <div className="er-column" key={c.name}>
          <span className="er-key">{c.key}</span>
          <span className="er-name">{c.name}</span>
          <span className="muted">{c.type.split('(')[0]}</span>
        </div>
      ))}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { table: TableCard };

function layout(tables: Table[], rels: Relation[], keysOnly: boolean, selected: string) {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: 'LR', nodesep: 30, ranksep: 100 });
  graph.setDefaultEdgeLabel(() => ({}));
  const names = new Set(tables.map((t) => t.name));
  const visible = rels.filter((r) => names.has(r.table) && names.has(r.refTable));

  const data = tables.map((t) => {
    const pk = primaryKey(t);
    const fk = new Set(visible.filter((r) => r.table === t.name).flatMap((r) => r.columns));
    const columns = t.columns
      .map((c) => ({ ...c, key: pk.includes(c.name) ? 'PK' : fk.has(c.name) ? 'FK' : '' }))
      .filter((c) => !keysOnly || c.key);
    graph.setNode(t.name, { width: WIDTH, height: 34 + columns.length * 22 });
    return { name: t.name, columns, selected: t.name === selected };
  });
  // 参照先(親)を左に配置する
  visible.forEach((r, i) => graph.setEdge(r.refTable, r.table, {}, String(i)));
  dagre.layout(graph);

  const nodes: TableNode[] = data.map((d) => {
    const p = graph.node(d.name);
    return { id: d.name, type: 'table', data: d, position: { x: p.x - p.width / 2, y: p.y - p.height / 2 } };
  });
  const edges: Edge[] = visible.map((r, i) => ({
    id: String(i),
    source: r.refTable,
    target: r.table,
    label: r.columns.join(', '),
    style: r.inferred ? { strokeDasharray: '6 4' } : undefined,
    markerStart: { type: MarkerType.ArrowClosed, orient: 'auto-start-reverse' },
  }));
  return { nodes, edges };
}

export function ErDiagram({ tables, relations, selected, onSelect }: {
  tables: Table[];
  relations: Relation[];
  selected: string;
  onSelect: (name: string) => void;
}) {
  const [keysOnly, setKeysOnly] = useState(tables.length > 15);
  const [focus, setFocus] = useState(false);

  const shown = useMemo(() => {
    if (!focus) return tables;
    const near = new Set([selected]);
    for (const r of relations) {
      if (r.table === selected) near.add(r.refTable);
      if (r.refTable === selected) near.add(r.table);
    }
    return tables.filter((t) => near.has(t.name));
  }, [tables, relations, focus, selected]);

  const graph = useMemo(
    () => layout(shown, relations, keysOnly, selected),
    // 選択の切り替えだけでは再配置しない
    [shown, relations, keysOnly],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(graph.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(graph.edges);
  useEffect(() => {
    setNodes(graph.nodes);
    setEdges(graph.edges);
  }, [graph, setNodes, setEdges]);
  useEffect(() => {
    setNodes((list) => list.map((n) => ({ ...n, data: { ...n.data, selected: n.id === selected } })));
  }, [selected, graph, setNodes]);

  return (
    <div className="er">
      <div className="er-toolbar">
        <label><input type="checkbox" checked={keysOnly} onChange={(e) => setKeysOnly(e.target.checked)} /> キー列のみ</label>
        <label><input type="checkbox" checked={focus} onChange={(e) => setFocus(e.target.checked)} /> 選択テーブルの周辺のみ</label>
        <span className="muted">実線: 外部キー / 破線: 推測</span>
      </div>
      <div className="er-canvas">
        <ReactFlow
          key={`${shown.map((t) => t.name).join()}:${keysOnly}`}
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) => onSelect(node.id)}
          nodesConnectable={false}
          deleteKeyCode={null}
          minZoom={0.05}
          fitView
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
    </div>
  );
}
