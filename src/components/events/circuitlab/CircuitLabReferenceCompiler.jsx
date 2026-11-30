import ReferenceCompiler from '../../general/ReferenceCompiler';
import { circuitLabReferenceCompilerConfig } from './referenceCompilerConfig';

export default function CircuitLabReferenceCompiler({ currentUser }) {
  return <ReferenceCompiler config={circuitLabReferenceCompilerConfig} currentUser={currentUser} />;
}
