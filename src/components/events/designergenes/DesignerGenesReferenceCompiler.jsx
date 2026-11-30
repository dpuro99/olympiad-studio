import ReferenceCompiler from '../../general/ReferenceCompiler';
import { designerGenesReferenceCompilerConfig } from './referenceCompilerConfig';

export default function DesignerGenesReferenceCompiler({ currentUser }) {
  return <ReferenceCompiler config={designerGenesReferenceCompilerConfig} currentUser={currentUser} />;
}
