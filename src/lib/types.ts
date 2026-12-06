export interface Column {
  name: string;
  type: string;
  nullable: boolean;
  default?: string;
  autoIncrement: boolean;
  generated?: string;
  onUpdate?: string;
  charset?: string;
  collation?: string;
  comment?: string;
}

export type IndexKind = 'PRIMARY' | 'UNIQUE' | 'INDEX' | 'FULLTEXT' | 'SPATIAL';

export interface Index {
  name: string;
  kind: IndexKind;
  /** カラム名。プレフィックス指定は name(10)、式インデックスは (expr) */
  columns: string[];
}

export interface ForeignKey {
  name: string;
  columns: string[];
  refTable: string;
  refColumns: string[];
  onDelete?: string;
  onUpdate?: string;
}

export interface Table {
  name: string;
  columns: Column[];
  indexes: Index[];
  foreignKeys: ForeignKey[];
  engine?: string;
  charset?: string;
  collation?: string;
  comment?: string;
}

export interface Schema {
  tables: Table[];
  warnings: string[];
}

export interface Relation {
  table: string;
  columns: string[];
  refTable: string;
  refColumns: string[];
  inferred: boolean;
}
