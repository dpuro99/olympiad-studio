import ReferenceCompiler from '../../general/ReferenceCompiler';
import { chemistryLabReferenceCompilerConfig } from './referenceCompilerConfig';

export default function ChemistryLabReferenceCompiler({ currentUser }) {
  return <ReferenceCompiler config={chemistryLabReferenceCompilerConfig} currentUser={currentUser} />;
}
