import React from 'react';
import Header from '@/components/Header';
import ArchitectureSection from '@/components/ArchitectureSection';
import TechStackSection from '@/components/TechStackSection';
import FooterSection from '@/components/FooterSection';

const Docs: React.FC = () => {
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="pt-16">
        <ArchitectureSection />
        <TechStackSection />
      </main>
      <FooterSection />
    </div>
  );
};

export default Docs;
