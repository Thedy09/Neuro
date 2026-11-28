import React from 'react';
import Header from '@/components/Header';
import HeroSection from '@/components/HeroSection';
import FooterSection from '@/components/FooterSection';

const Index: React.FC = () => {
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <HeroSection />
      <FooterSection />
    </div>
  );
};

export default Index;
